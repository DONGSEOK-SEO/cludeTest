// 건축 설계공모 조회 (DB에서만 읽음, 외부 요청 없음)
import "server-only";
import {
  EAIS_LIST_URL,
  g2bNoticeUrl,
  hubDetailUrl,
  type CompetitionDetail,
  type CompetitionItem,
  type CompetitionListResult,
  type CompetitionQuery,
  type JurorHistory,
  isPhase,
} from "../../competition-types";
import { q } from "../db";
import { entrantKey, entryCountFrom, stripEntryTag, tidyEntrant } from "./entrants";
import { ensureEntrants } from "./entrantsSchema";
import { opinionMarkdown } from "../../opinionFormat";
import { archActFromText } from "./archAct";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZE = 50;
export const EXPORT_LIMIT = 5000;
// 나중에 더한 열(link_url, extra)이 아직 없는 DB에서도 조회가 되게, 인스턴스마다 처음 한 번 열을 붙인다(이미 있으면 아무 일도 안 함)
let columnsReady: Promise<unknown> | null = null;
function ready() {
  // extra(2026-12-14)도 같은 방식: 상세 조회가 매일 수집(ensureSchema)보다 먼저 배포되면 열이 없어 오류가 났다
  // 참가 사무소(hub_result·competition_entrants, 2026-12-16)도 같은 이유로 여기서 만든다
  columnsReady ??= q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS link_url TEXT, ADD COLUMN IF NOT EXISTS extra JSONB`)
    .then(() => ensureEntrants())
    .catch((e) => {
      columnsReady = null;
      throw e;
    });
  return columnsReady;
}

const like = (v: string) => `%${v.replace(/[%_\\]/g, "\\$&")}%`;

export function parseQuery(p: URLSearchParams): CompetitionQuery {
  const s = (k: string) => (p.get(k) ?? "").trim();
  const st = s("status");
  const src = s("source");
  return {
    status: st === "ongoing" || st === "done" || isPhase(st) ? st : "",
    q: s("q").slice(0, 100),
    juror: s("juror").slice(0, 40),
    winner: s("winner").slice(0, 100),
    method: s("method").slice(0, 40),
    usage: s("usage").slice(0, 40),
    sido: s("sido").slice(0, 40),
    source: src === "hub" || src === "eais" || src === "seoul" || src === "g2b" ? src : "",
    from: ISO.test(s("from")) ? s("from") : "",
    to: ISO.test(s("to")) ? s("to") : "",
    page: Math.max(1, Math.floor(Number(s("page")) || 1)),
  };
}

function where(f: CompetitionQuery) {
  const cond = ["c.dup_of IS NULL"];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replaceAll("?", `$${params.length}`));
  };
  // 진행중 = 진행 단계가 완료가 아닌 것 전부. 완료·단계는 날짜로 계산한 진행 단계로 거른다(심사일이 지난 공모는 상태값이 진행중이어도 완료)
  if (f.status === "ongoing") cond.push(`coalesce(${PHASE_SQL}, 'ongoing') <> 'done'`);
  else if (f.status) add(`(${PHASE_SQL}) = ?`, f.status);
  if (f.source) add("c.source = ?", f.source);
  if (f.q) add("(c.title ILIKE ? OR c.org_name ILIKE ?)", like(f.q));
  if (f.juror) add("EXISTS (SELECT 1 FROM competition_jurors j WHERE j.competition_id = c.id AND j.name ILIKE ?)", like(f.juror));
  if (f.winner) add("EXISTS (SELECT 1 FROM competition_winners w WHERE w.competition_id = c.id AND (w.company ILIKE ? OR w.designer ILIKE ?))", like(f.winner));
  if (f.method) add("c.method = ?", f.method);
  if (f.usage) add("c.usage = ?", f.usage);
  if (f.sido) add("c.sido = ?", f.sido);
  if (f.from) add("c.notice_date >= ?", f.from);
  if (f.to) add("c.notice_date <= ?", f.to);
  return { sql: cond.join(" AND "), params };
}

/**
 * 진행 단계(competition-types.ts competitionPhase와 같은 규칙). 시각은 한국 시각 "YYYY-MM-DD HH:MI" 글자로 비교하고,
 * 날짜만 있는 마감은 그날 23:59까지로 본다
 */
const NOW_KST = `to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI')`;
const END = (col: string) => `(CASE WHEN length(${col}) = 10 THEN ${col} || ' 23:59' ELSE left(${col}, 16) END)`;
export const PHASE_SQL = `CASE
  WHEN c.has_result THEN 'done'
  WHEN c.review_date < (now() AT TIME ZONE 'Asia/Seoul')::date THEN 'done'
  WHEN left(c.notice_at, 16) > ${NOW_KST} THEN 'upcoming'
  WHEN ${END("c.reg_end")} >= ${NOW_KST} THEN 'register'
  WHEN ${END("c.submit_end")} >= ${NOW_KST} THEN 'submit'
  WHEN c.review_date IS NOT NULL THEN 'review'
  WHEN c.status = 'done' THEN 'done'
  WHEN coalesce(c.reg_end, c.submit_end) IS NOT NULL THEN 'review'
END`;

const COLS = `c.id, c.source, c.pbp_no, c.cycl, c.title, c.method, c.usage, c.scale_m2, c.arch_act, c.org_name, c.org_type, c.location, c.sido,
  c.total_cost, c.construct_cost, c.design_fee, c.notice_at, c.reg_end, c.submit_end, to_char(c.review_date, 'YYYY-MM-DD') AS review_date,
  c.announce_date, c.status, ${PHASE_SQL} AS phase, c.has_result, c.link_url,
  (SELECT string_agg(j.name, ', ' ORDER BY j.reserve, j.ord) FROM competition_jurors j WHERE j.competition_id = c.id) AS juror_names,
  (SELECT w.company FROM competition_winners w WHERE w.competition_id = c.id ORDER BY w.is_winner DESC, w.rank_sn LIMIT 1) AS winner_company`;

type Row = Omit<CompetitionItem, "url">;
export const withUrl = (r: Row): CompetitionItem => ({
  ...r,
  // 사업범위가 아직 비어 있으면(다음 수집 전) 공모명에서 바로 계산해 보여 준다
  arch_act: r.arch_act ?? archActFromText(r.title),
  url:
    r.source === "hub"
      ? hubDetailUrl(r.pbp_no, r.cycl, r.has_result)
      : r.source === "eais"
        ? (r.link_url ?? EAIS_LIST_URL)
        : r.source === "seoul"
          ? (r.link_url ?? "https://project.seoul.go.kr/view/viewListCptt.do")
        : g2bNoticeUrl(r.pbp_no, r.cycl),
});

const ORDER = "c.notice_date DESC NULLS LAST, c.id DESC";

export async function listCompetitions(f: CompetitionQuery): Promise<CompetitionListResult> {
  await ready();
  const w = where(f);
  const [rows, [cnt], methods, usages, sidos, last] = await Promise.all([
    q<Row>(`SELECT ${COLS} FROM competitions c WHERE ${w.sql} ORDER BY ${ORDER} LIMIT ${PAGE_SIZE} OFFSET ${(f.page - 1) * PAGE_SIZE}`, w.params),
    q<{ n: string }>(`SELECT count(*) AS n FROM competitions c WHERE ${w.sql}`, w.params),
    q<{ v: string }>(`SELECT DISTINCT method AS v FROM competitions WHERE method IS NOT NULL ORDER BY 1`),
    q<{ v: string }>(`SELECT usage AS v FROM competitions WHERE usage IS NOT NULL GROUP BY usage ORDER BY count(*) DESC`),
    q<{ v: string }>(`SELECT sido AS v FROM competitions WHERE sido IS NOT NULL AND dup_of IS NULL GROUP BY sido ORDER BY count(*) DESC`),
    q<{ finished_at: string | null; ok: boolean | null }>(
      `SELECT to_char(finished_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') AS finished_at, ok
         FROM competition_collect_runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1`,
    ),
  ]);
  return {
    rows: rows.map(withUrl),
    total: Number(cnt?.n ?? 0),
    page: f.page,
    size: PAGE_SIZE,
    methods: methods.map((m) => m.v),
    usages: usages.map((m) => m.v),
    sidos: sidos.map((m) => m.v),
    lastCollect: last[0] ?? null,
  };
}

export async function exportCompetitions(f: CompetitionQuery) {
  await ready();
  const w = where(f);
  const rows = await q<Row>(`SELECT ${COLS} FROM competitions c WHERE ${w.sql} ORDER BY ${ORDER} LIMIT ${EXPORT_LIMIT + 1}`, w.params);
  return { rows: rows.slice(0, EXPORT_LIMIT).map(withUrl), truncated: rows.length > EXPORT_LIMIT, limit: EXPORT_LIMIT };
}

export async function competitionDetail(id: string): Promise<CompetitionDetail | null> {
  await ready();
  if (!/^\d{1,18}$/.test(id)) return null;
  const [item] = await q<
    Row & {
      purpose: string | null;
      dept: string | null;
      schedule: { name: string; date: string }[] | null;
      extra: CompetitionDetail["extra"] | null;
      result_files: { kind: string; name: string }[] | null;
      hub_opinion: string | null;
      hub_opinion_via: string | null;
    }
  >(
    `SELECT ${COLS}, c.purpose, c.dept, c.schedule, c.extra, c.hub_opinion, c.hub_opinion_via,
            (SELECT jsonb_agg(jsonb_build_object('kind', f->>'kind', 'name', f->>'name')) FROM jsonb_array_elements(c.hub_result->'files') f) AS result_files
       FROM competitions c WHERE c.id = $1`,
    [id],
  );
  if (!item) return null;
  const [jurors, winners, entrantRows] = await Promise.all([
    q<CompetitionDetail["jurors"][number]>(
      `SELECT j.judge_no, j.name, j.org, j.position, j.reserve, coalesce(j.fields, '{}') AS fields,
              (SELECT count(*)::int FROM competition_jurors x JOIN competitions xc ON xc.id = x.competition_id
                 WHERE x.judge_no = j.judge_no AND xc.dup_of IS NULL) AS history_count
         FROM competition_jurors j WHERE j.competition_id = $1 ORDER BY j.reserve, j.ord`,
      [id],
    ),
    q<CompetitionDetail["winners"][number]>(
      `SELECT rank_sn, award, company, designer, is_winner, description FROM competition_winners WHERE competition_id = $1 ORDER BY rank_sn`,
      [id],
    ),
    q<{ name: string; via: string }>(`SELECT name, via FROM competition_entrants WHERE competition_id = $1 ORDER BY ord`, [id]),
  ]);
  const prizeKeys = new Set(winners.flatMap((w) => (w.company ?? "").split(/\s*[,+&/]\s*/).map(entrantKey)));
  // 직원이 읽은 것(manual)은 그대로, 글자 PDF·OCR로 읽은 것은 사무소 이름 꼴만(2026-12-17 전 저장분에 문장 조각·[단독응모]가 섞여 있다)
  const seen = new Set<string>();
  const entrants = entrantRows.flatMap((e) => {
    const name = e.via === "manual" ? stripEntryTag(e.name) : tidyEntrant(e.name);
    if (!name || seen.has(entrantKey(name))) return [];
    seen.add(entrantKey(name));
    return [{ name, prize: prizeKeys.has(entrantKey(name)) }];
  });
  const { purpose, dept, schedule, extra, result_files, hub_opinion, hub_opinion_via, ...rest } = item;
  // 원문 글자는 그대로 두고, 화면용 마크다운(심사위원·작품별 제목, 끊긴 줄 잇기)을 함께 준다
  const opinion = hub_opinion
    ? { text: hub_opinion, md: opinionMarkdown(hub_opinion, jurors.map((j) => j.name)), ocr: hub_opinion_via === "ocr" }
    : null;
  return { item: withUrl(rest), purpose, dept, schedule: schedule ?? [], extra: extra ?? {}, jurors, winners, entrants, resultFiles: result_files ?? [], opinion, entryCount: entryCountFrom(hub_opinion) };
}

/** 심사위원 한 명이 이 DB에서 심사한 공모 목록 */
export async function jurorHistory(judgeNo: string): Promise<JurorHistory | null> {
  await ready();
  if (!/^[0-9a-fA-F-]{8,64}$/.test(judgeNo)) return null;
  const rows = await q<Row & { reserve: boolean; j_name: string; j_org: string | null; j_position: string | null; j_fields: string[] | null }>(
    `SELECT ${COLS}, j.reserve, j.name AS j_name, j.org AS j_org, j.position AS j_position, j.fields AS j_fields
       FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id
      WHERE j.judge_no = $1 AND c.dup_of IS NULL ORDER BY ${ORDER}`,
    [judgeNo],
  );
  if (!rows.length) return null;
  const top = rows[0];
  return {
    juror: { judge_no: judgeNo, name: top.j_name, org: top.j_org, position: top.j_position, fields: top.j_fields ?? [] },
    rows: rows.map((r) => {
      const it = withUrl(r);
      return {
        id: it.id,
        pbp_no: it.pbp_no,
        title: it.title,
        org_name: it.org_name,
        notice_at: it.notice_at,
        review_date: it.review_date,
        status: it.status,
        winner_company: it.winner_company,
        url: it.url,
        reserve: r.reserve,
      };
    }),
  };
}
