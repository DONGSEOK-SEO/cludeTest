// 건축HUB 심사결과서류(2026-12-16): 결과가 등록된 공모의 서류 목록을 받고, 심사결과(의결서)에서 참가 사무소(미입상 포함)를 채운다.
// - 서류 목록(심사결과·심사의견·투표결과 등 PDF)은 competitions.hub_result 에 둔다. 상세 화면에서 원문 PDF를 열 수 있게 한다
// - 의결서가 글자 있는 PDF면 바로 읽는다(via 'text'). 스캔본은 직원이 화면으로 읽어 data/hub-entrants.json 에 적고(via 'manual'),
//   수집 때 그 파일을 DB에 입힌다(2026-12-16 결정. 2026-12-17부터 스캔본은 collectHubOpinions 가 Vision OCR로도 읽음)
import "server-only";
import manual from "@/data/hub-entrants.json";
import { q } from "../db";
import { pdfText } from "./docs";
import { entrantKey, entryCountFrom, parseEntrants } from "./entrants";
import { HubClient, HubDownloadError, type HubResultFile } from "./hub";
import { ensureEntrants } from "./entrantsSchema";
import { hasVision, OcrBudgetError, OcrServiceError, ocrPdf } from "./ocr";

/** data/hub-entrants.json 한 줄: 열쇠는 "공고번호|차수" */
interface ManualEntry {
  title?: string;
  names: string[];
}
const MANUAL = manual as Record<string, ManualEntry>;

export interface HubResult {
  files: { kind: HubResultFile["kind"]; name: string; file: string }[];
  via: "text" | "ocr" | "manual" | "pending" | "none"; // none: 의결서 없음, pending: 스캔본이라 OCR·직원 읽기 차례
  at: string;
  error?: string;
}

async function saveEntrants(id: string, names: string[], via: "text" | "ocr" | "manual") {
  await q(`DELETE FROM competition_entrants WHERE competition_id = $1`, [id]);
  const uniq = [...new Map(names.map((n) => [entrantKey(n), n.replace(/\u0000/g, "").trim()])).entries()].filter(([k]) => k.length >= 2);
  if (!uniq.length) return 0;
  await q(
    `INSERT INTO competition_entrants (competition_id, akey, name, ord, via)
     SELECT $1, t.k, t.n, t.o, $4 FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS t(k, n, o)`,
    [id, uniq.map(([k]) => k), uniq.map(([, n]) => n), via],
  );
  return uniq.length;
}

/** 직원이 읽어 둔 파일(data/hub-entrants.json)을 DB에 입힌다. 같은 공모에 글자 PDF로 읽은 것이 있어도 이쪽이 앞선다 */
export async function applyManualEntrants() {
  const keys = Object.keys(MANUAL);
  if (!keys.length) return { entries: 0, applied: 0 };
  const rows = await q<{ id: string; k: string; via: string | null; n: number }>(
    `SELECT c.id, c.pbp_no || '|' || c.cycl AS k, c.hub_result->>'via' AS via,
            (SELECT count(*)::int FROM competition_entrants e WHERE e.competition_id = c.id AND e.via = 'manual') AS n
       FROM competitions c WHERE c.source = 'hub' AND c.pbp_no || '|' || c.cycl = ANY($1::text[])`,
    [keys],
  );
  let applied = 0;
  for (const r of rows) {
    const names = MANUAL[r.k]?.names ?? [];
    if (r.via === "manual" && r.n === new Set(names.map(entrantKey)).size) continue; // 이미 입힘
    await saveEntrants(r.id, names, "manual");
    await q(
      `UPDATE competitions SET hub_result = jsonb_set(coalesce(hub_result, '{"files":[]}'::jsonb), '{via}', '"manual"'), hub_result_at = coalesce(hub_result_at, now()) WHERE id = $1`,
      [r.id],
    );
    applied++;
  }
  return { entries: keys.length, matched: rows.length, applied };
}

/**
 * 결과가 등록된 건축HUB 공모의 심사결과서류를 받는다(처음 보는 것, 서류가 없던 것은 7일 뒤 다시).
 * 의결서가 글자 PDF면 참가 사무소를 바로 채우고, 스캔본이면 'pending'(직원이 읽을 차례)으로 둔다.
 */
export async function collectHubResults(hub: HubClient, deadline: number, limit = 400) {
  await ensureEntrants();
  const todo = await q<{ id: string; pbp_no: string; cycl: string }>(
    `SELECT id, pbp_no, cycl FROM competitions
      WHERE source = 'hub' AND has_result
        AND (hub_result_at IS NULL OR (hub_result->>'via' = 'none' AND hub_result_at < now() - interval '7 days'))
      ORDER BY notice_date DESC NULLS LAST LIMIT $1`,
    [limit],
  );
  let done = 0;
  let text = 0;
  let pending = 0;
  let downFail = false;
  const errors: string[] = [];
  for (const c of todo) {
    if (Date.now() > deadline - 10_000) break;
    const r: HubResult = { files: [], via: "none", at: new Date().toISOString() };
    try {
      r.files = await hub.results(c.pbp_no, Number(c.cycl));
      const main = r.files.find((f) => f.kind === "result") ?? r.files.find((f) => f.kind === "vote");
      if (main) {
        r.via = "pending";
        if (!MANUAL[`${c.pbp_no}|${c.cycl}`] && !downFail) {
          const buf = await hub.resultFile(main.file).catch((e) => {
            if (e instanceof HubDownloadError) downFail = true; // 다운로드 장애: 남은 공모는 서류 목록만 받는다
            throw e;
          });
          const t = await pdfText(buf, 8).catch(() => "");
          if (t.replace(/\s/g, "").length > 40) {
            const jurorOrgs = await q<{ org: string }>(`SELECT DISTINCT org FROM competition_jurors WHERE competition_id = $1 AND org IS NOT NULL`, [c.id]);
            const names = parseEntrants(t, new Set(jurorOrgs.map((j) => entrantKey(j.org))));
            if (names.length) {
              await saveEntrants(c.id, names, "text");
              r.via = "text";
              text++;
            }
          }
        }
        if (r.via === "pending") pending++;
      }
    } catch (e) {
      r.error = (e as Error).message.slice(0, 200);
      errors.push(`${c.pbp_no}: ${r.error}`);
    }
    await q(`UPDATE competitions SET hub_result = $2, hub_result_at = now() WHERE id = $1`, [c.id, JSON.stringify(r)]);
    done++;
  }
  const manualApplied = await applyManualEntrants();
  return { queued: todo.length, done, text, pending, manual: manualApplied, ...(errors.length ? { errors: errors.slice(0, 10) } : {}) };
}

const OPINION_PAGES = 12; // 심사의견서는 위원 수만큼 쪽이 늘어난다. 앞 12쪽까지만 읽는다
const RESULT_PAGES = 3; // 의결서·투표결과는 1~2쪽

const hasText = (t: string) => t.replace(/\s/g, "").length > 40;

/**
 * 심사평(심사의견 PDF)을 글자로 저장하고, 스캔본 의결서의 참가 사무소를 OCR로 채운다(2026-12-17).
 * - 글자 PDF면 그대로(via text). 스캔본은 GOOGLE_VISION_KEY 가 있을 때만 OCR(via ocr), 없으면 'scan'으로 두고 키가 생기면 다시 본다
 * - 이번 달 무료 쪽수(ocr.ts)를 다 쓰면 멈추고 다음 달에 이어 한다
 */
export async function collectHubOpinions(hub: HubClient, deadline: number, limit = 200) {
  await ensureEntrants();
  const vision = hasVision();
  // 2026-12-17 10:30 전 'error'(다운로드 장애·글자 속 NUL 저장 실패)는 한 번 더 본다
  const todo = await q<{ id: string; pbp_no: string; cycl: string; files: HubResult["files"]; via: string | null; opinion_via: string | null }>(
    `SELECT id, pbp_no, cycl, hub_result->'files' AS files, hub_result->>'via' AS via, hub_opinion_via AS opinion_via
       FROM competitions
      WHERE source = 'hub' AND jsonb_array_length(coalesce(hub_result->'files', '[]'::jsonb)) > 0
        AND ${vision ? "(hub_ocr_at IS NULL OR (hub_opinion_via = 'error' AND hub_ocr_at < '2026-12-17 10:30+09'))" : "hub_opinion_via IS NULL"}
      ORDER BY notice_date DESC NULLS LAST LIMIT $1`,
    [limit],
  );
  let opinions = 0;
  let ocrPages = 0;
  let entrants = 0;
  let budget = false;
  let stopped = "";
  const errors: string[] = [];
  for (const c of todo) {
    if (Date.now() > deadline - 15_000) break;
    try {
      const op = c.files.find((f) => f.kind === "opinion");
      let opinion: string | null = null;
      let opinionVia: string | null = op ? null : "none";
      if (op && c.opinion_via !== "text" && c.opinion_via !== "ocr") {
        const buf = await hub.resultFile(op.file);
        const t = await pdfText(buf, OPINION_PAGES).catch(() => "");
        if (hasText(t)) [opinion, opinionVia] = [t, "text"];
        else if (vision) {
          const r = await ocrPdf(buf, OPINION_PAGES);
          ocrPages += r.pages;
          [opinion, opinionVia] = hasText(r.text) ? [r.text, "ocr"] : [null, "empty"];
        } else opinionVia = "scan";
      }
      // 스캔본 의결서의 참가 사무소(직원이 읽어 둔 것이 없을 때만)
      if (vision && c.via === "pending" && !MANUAL[`${c.pbp_no}|${c.cycl}`]) {
        const main = c.files.find((f) => f.kind === "result") ?? c.files.find((f) => f.kind === "vote");
        if (main) {
          const r = await ocrPdf(await hub.resultFile(main.file), RESULT_PAGES);
          ocrPages += r.pages;
          const jurorOrgs = await q<{ org: string }>(`SELECT DISTINCT org FROM competition_jurors WHERE competition_id = $1 AND org IS NOT NULL`, [c.id]);
          const names = parseEntrants(r.text, new Set(jurorOrgs.map((j) => entrantKey(j.org))), true);
          if (names.length) {
            await saveEntrants(c.id, names, "ocr");
            await q(`UPDATE competitions SET hub_result = jsonb_set(hub_result, '{via}', '"ocr"') WHERE id = $1`, [c.id]);
            entrants++;
          }
        }
      }
      if (opinion) opinions++;
      await q(
        `UPDATE competitions SET hub_opinion = coalesce($2, hub_opinion), hub_opinion_via = coalesce($3, hub_opinion_via),
                hub_ocr_at = CASE WHEN $4 THEN now() ELSE hub_ocr_at END WHERE id = $1`,
        [c.id, opinion?.replace(/\u0000/g, "").slice(0, 60_000) ?? null, opinionVia, vision],
      );
    } catch (e) {
      if (e instanceof OcrBudgetError) {
        budget = true;
        break;
      }
      if (e instanceof OcrServiceError || e instanceof HubDownloadError) {
        stopped = e.message;
        break;
      }
      const msg = (e as Error).message.slice(0, 200);
      errors.push(`${c.pbp_no}: ${msg}`);
      // 같은 서류에서 계속 막히지 않게 표시하고 넘어간다(다시 보려면 hub_ocr_at 을 비운다)
      await q(`UPDATE competitions SET hub_opinion_via = coalesce(hub_opinion_via, 'error'), hub_ocr_at = CASE WHEN $2 THEN now() ELSE hub_ocr_at END WHERE id = $1`, [c.id, vision]);
    }
  }
  return { vision, queued: todo.length, opinions, entrants, ocrPages, ...(budget ? { budget: "이번 달 OCR 쪽수 다 씀" } : {}), ...(stopped ? { stopped } : {}), ...(errors.length ? { errors: errors.slice(0, 10) } : {}) };
}

/**
 * 응모팀 수 정리와 집계. 건축HUB는 저장된 심사의견서 글자에서 심사번호 가짓수를 세어 entry_count 에 적는다(via 'hub').
 * 돌려주는 값: 전체 공모(겹친 것 뺀) 중 응모팀 수가 있는 건수, 출처별 건수, 나라장터 참가업체수와 건축HUB 수가 둘 다 있는 공모의 비교(검증용).
 */
export async function fillEntryCounts() {
  await ensureEntrants();
  const rows = await q<{ id: string; pbp_no: string; hub_opinion: string }>(
    `SELECT id::text, pbp_no, hub_opinion FROM competitions WHERE hub_opinion IS NOT NULL AND entry_count IS NULL`,
  );
  const hit: { id: string; n: number }[] = [];
  const miss: { no: string; len: number; hint: string }[] = [];
  for (const r of rows) {
    const n = entryCountFrom(r.hub_opinion);
    if (n) hit.push({ id: r.id, n });
    else {
      const i = r.hub_opinion.search(/번호|응모작|작품/);
      miss.push({ no: r.pbp_no, len: r.hub_opinion.length, hint: r.hub_opinion.slice(Math.max(0, i - 20), Math.max(0, i) + 90).replace(/\s+/g, " ") });
    }
  }
  if (hit.length) {
    await q(
      `UPDATE competitions c SET entry_count = t.n, entry_count_via = 'hub' FROM unnest($1::bigint[], $2::int[]) AS t(id, n) WHERE c.id = t.id`,
      [hit.map((h) => h.id), hit.map((h) => h.n)],
    );
  }
  const [tot] = await q<{ total: string; own: string; any: string }>(
    `SELECT count(*)::text AS total,
            count(*) FILTER (WHERE c.entry_count IS NOT NULL)::text AS own,
            count(*) FILTER (WHERE c.entry_count IS NOT NULL
                                OR EXISTS (SELECT 1 FROM competitions d WHERE d.dup_of = c.id AND d.entry_count IS NOT NULL))::text AS any
       FROM competitions c WHERE c.dup_of IS NULL`,
  );
  const bySource = await q<{ source: string; total: string; n: string }>(
    `SELECT c.source, count(*)::text AS total,
            count(*) FILTER (WHERE c.entry_count IS NOT NULL
                                OR EXISTS (SELECT 1 FROM competitions d WHERE d.dup_of = c.id AND d.entry_count IS NOT NULL))::text AS n
       FROM competitions c WHERE c.dup_of IS NULL GROUP BY c.source ORDER BY c.source`,
  );
  const g2bDist = await q<{ n: number; cnt: string }>(
    `SELECT entry_count AS n, count(*)::text AS cnt FROM competitions WHERE entry_count_via = 'g2b' GROUP BY entry_count ORDER BY entry_count`,
  );
  const pairs = await q<{ no: string; g2b: number; hub: number }>(
    `SELECT d.pbp_no AS no, d.entry_count AS g2b, c.entry_count AS hub
       FROM competitions d JOIN competitions c ON c.id = d.dup_of
      WHERE d.entry_count_via = 'g2b' AND c.entry_count_via = 'hub' LIMIT 60`,
  );
  return { hubFilled: hit.length, hubMiss: miss.slice(0, 50), total: Number(tot.total), withCount: Number(tot.any), own: Number(tot.own), bySource, g2bDist, pairs };
}
