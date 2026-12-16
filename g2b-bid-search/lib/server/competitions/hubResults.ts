// 건축HUB 심사결과서류(2026-12-16): 결과가 등록된 공모의 서류 목록을 받고, 심사결과(의결서)에서 참가 사무소(미입상 포함)를 채운다.
// - 서류 목록(심사결과·심사의견·투표결과 등 PDF)은 competitions.hub_result 에 둔다. 상세 화면에서 원문 PDF를 열 수 있게 한다
// - 의결서가 글자 있는 PDF면 바로 읽는다(via 'text'). 스캔본은 직원이 화면으로 읽어 data/hub-entrants.json 에 적고(via 'manual'),
//   수집 때 그 파일을 DB에 입힌다(대표 결정 2026-12-16: OCR 서비스 대신 요청할 때마다 직원이 읽어 채움)
import "server-only";
import manual from "@/data/hub-entrants.json";
import { q } from "../db";
import { pdfText } from "./docs";
import { entrantKey, parseEntrants } from "./entrants";
import { HubClient, type HubResultFile } from "./hub";
import { ensureEntrants } from "./entrantsSchema";

/** data/hub-entrants.json 한 줄: 열쇠는 "공고번호|차수" */
interface ManualEntry {
  title?: string;
  names: string[];
}
const MANUAL = manual as Record<string, ManualEntry>;

export interface HubResult {
  files: { kind: HubResultFile["kind"]; name: string; file: string }[];
  via: "text" | "manual" | "pending" | "none"; // none: 의결서 없음
  at: string;
  error?: string;
}

async function saveEntrants(id: string, names: string[], via: "text" | "manual") {
  await q(`DELETE FROM competition_entrants WHERE competition_id = $1`, [id]);
  const uniq = [...new Map(names.map((n) => [entrantKey(n), n.trim()])).entries()].filter(([k]) => k.length >= 2);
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
  const errors: string[] = [];
  for (const c of todo) {
    if (Date.now() > deadline - 10_000) break;
    const r: HubResult = { files: [], via: "none", at: new Date().toISOString() };
    try {
      r.files = await hub.results(c.pbp_no, Number(c.cycl));
      const main = r.files.find((f) => f.kind === "result") ?? r.files.find((f) => f.kind === "vote");
      if (main) {
        r.via = "pending";
        if (!MANUAL[`${c.pbp_no}|${c.cycl}`]) {
          const buf = await hub.resultFile(main.file);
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
