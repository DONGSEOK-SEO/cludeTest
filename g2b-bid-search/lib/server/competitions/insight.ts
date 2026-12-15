// 설계공모 상세 페이지의 분석 자료(스코어러 공모 상세의 '심사위원 분석'·'공모 분석'처럼). DB에서만 읽는다.
import "server-only";
import type { CompetitionInsight, InsightGroup, InsightJuror, InsightRecent, PctKey } from "../../competition-types";
import { q } from "../db";
import { nameKey } from "./kira";
import { PHASE_SQL } from "./query";

const num = (v: unknown) => (v == null ? null : Number(v));
const RECENT_COLS = `c.id::text AS id, c.title, c.org_name, c.notice_at, c.status, ${PHASE_SQL} AS phase, c.usage, c.sido`;
const PCT_KEYS: PctKey[] = ["appoint", "sido", "focus", "scale", "site", "fee", "cost"];
const SITE_SQL = `(CASE WHEN c.extra->>'siteArea' ~ '^[0-9.]+$' THEN (c.extra->>'siteArea')::numeric END)`;
const COST_SQL = `(CASE WHEN coalesce(c.construct_cost, c.total_cost) BETWEEN 1e7 AND 1e13 THEN coalesce(c.construct_cost, c.total_cost) END)`;
const FEE_SQL = `(CASE WHEN c.design_fee BETWEEN 1e6 AND 1e12 THEN c.design_fee END)`;
/** 전체 심사위원의 지표(위촉횟수·지역 수·분야 집중도·평균 연면적·대지면적·설계비·공사비)와 지표별 백분위(0~1, 값 없는 위원은 빼고) */
const RANKED_SQL = `
  per AS (
    SELECT j.judge_no, count(*) FILTER (WHERE NOT j.reserve) AS appoint, count(DISTINCT c.sido) AS sido,
           avg(CASE WHEN c.scale_m2 BETWEEN 10 AND 2e6 THEN c.scale_m2 END) AS scale, avg(${SITE_SQL}) AS site,
           avg(${FEE_SQL}) AS fee, avg(${COST_SQL}) AS cost
      FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id AND c.dup_of IS NULL GROUP BY j.judge_no),
  foc AS (
    SELECT judge_no, max(n)::float / sum(n) AS focus FROM (
      SELECT j.judge_no, c.usage, count(*) AS n FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id AND c.dup_of IS NULL
       WHERE c.usage IS NOT NULL GROUP BY 1, 2) u GROUP BY judge_no HAVING sum(n) >= 2),
  pv AS (SELECT p.*, f.focus FROM per p LEFT JOIN foc f USING (judge_no)),
  ranked AS (
    SELECT judge_no,
      ${["appoint", "sido", "focus", "scale", "site", "fee", "cost"]
        .map((k) => `CASE WHEN ${k} IS NOT NULL THEN percent_rank() OVER (PARTITION BY ${k} IS NULL ORDER BY ${k}) END AS p_${k}`)
        .join(",\n      ")}
      FROM pv)`;
const JUNK = new Set(["null", "-", "없음", "해당없음"]);
/** 준비 기간(공고일→제출 마감, 일). 날짜가 이상한 값(0일 미만·1년 넘음)은 뺀다 */
const PREP_SQL = `(CASE WHEN c.notice_date IS NOT NULL AND c.submit_end ~ '^\\d{4}-\\d{2}-\\d{2}'
  AND left(c.submit_end, 10)::date - c.notice_date BETWEEN 1 AND 365 THEN left(c.submit_end, 10)::date - c.notice_date END)`;

const pick = (r: Record<string, unknown>) => Object.fromEntries(PCT_KEYS.map((k) => [k, num(r[`p_${k}`])])) as Record<PctKey, number | null>;

export async function competitionInsight(id: string): Promise<CompetitionInsight | null> {
  if (!/^\d{1,18}$/.test(id)) return null;
  const [me] = await q<{
    sido: string | null;
    usage: string | null;
    method: string | null;
    org_name: string | null;
    files: { name: string; url: string }[] | null;
    prep: number | null;
  }>(`SELECT c.sido, c.usage, c.method, c.org_name, c.files, ${PREP_SQL} AS prep FROM competitions c WHERE c.id = $1`, [id]);
  if (!me) return null;

  const base = `c.dup_of IS NULL AND c.id <> $1`;
  const [jurors, jurorAvg, orgCount, orgRecent, groups, quarters, recentUsage, recentSido, winners, pctRows, pctOther, pctMine] = await Promise.all([
    q<Record<keyof InsightJuror, unknown>>(
      `WITH h AS (
         SELECT j.judge_no, x.reserve, xc.sido, xc.usage, xc.scale_m2, xc.design_fee, xc.construct_cost
           FROM competition_jurors j
           JOIN competition_jurors x ON x.judge_no = j.judge_no
           JOIN competitions xc ON xc.id = x.competition_id AND xc.dup_of IS NULL
          WHERE j.competition_id = $1)
       SELECT judge_no,
              count(*) FILTER (WHERE NOT reserve)::int AS appoint, count(*) FILTER (WHERE reserve)::int AS reserve, count(*)::int AS total,
              count(*) FILTER (WHERE sido = $2)::int AS same_sido, count(*) FILTER (WHERE usage = $3)::int AS same_usage,
              count(DISTINCT sido)::int AS sido_count, mode() WITHIN GROUP (ORDER BY sido) AS main_sido,
              (SELECT max(n) FROM (SELECT count(*) AS n FROM h h2 WHERE h2.judge_no = h.judge_no AND h2.usage IS NOT NULL GROUP BY h2.usage) u)::int AS top_usage_n,
              avg(scale_m2) AS avg_scale, avg(design_fee) AS avg_fee, avg(construct_cost) AS avg_cost
         FROM h GROUP BY judge_no`,
      [id, me.sido, me.usage],
    ),
    q<{ appoint: unknown; sido_count: unknown }>(
      `SELECT avg(appoint) AS appoint, avg(sido_count) AS sido_count FROM (
         SELECT j.judge_no, count(*) FILTER (WHERE NOT j.reserve) AS appoint, count(DISTINCT c.sido) AS sido_count
           FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id AND c.dup_of IS NULL GROUP BY j.judge_no) t`,
    ),
    me.org_name ? q<{ n: number }>(`SELECT count(*)::int AS n FROM competitions c WHERE c.dup_of IS NULL AND c.org_name = $1`, [me.org_name]) : [],
    me.org_name
      ? q<InsightRecent>(`SELECT ${RECENT_COLS} FROM competitions c WHERE ${base} AND c.org_name = $2 ORDER BY c.notice_date DESC NULLS LAST LIMIT 5`, [id, me.org_name])
      : [],
    q<Record<string, unknown>>(
      `SELECT g.key, count(*)::int AS n,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY c.scale_m2) AS scale,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY c.design_fee) AS fee,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY c.construct_cost) AS cost,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY c.design_fee / nullif(c.scale_m2, 0)) AS fee_m2,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY c.construct_cost / nullif(c.scale_m2, 0)) AS cost_m2,
              avg(${PREP_SQL}) AS prep
         FROM competitions c
         CROSS JOIN LATERAL (VALUES ('all'), (CASE WHEN c.method = $1 THEN 'method' END), (CASE WHEN c.usage = $2 THEN 'usage' END)) AS g(key)
        WHERE c.dup_of IS NULL AND g.key IS NOT NULL AND c.notice_date >= (now() AT TIME ZONE 'Asia/Seoul')::date - 1095
        GROUP BY g.key`,
      [me.method, me.usage],
    ),
    q<{ q: string; usage: number; sido: number }>(
      `SELECT to_char(s.d, 'YY') || '''' || ' ' || extract(quarter FROM s.d) || '/4' AS q,
              count(c.id) FILTER (WHERE c.usage = $1)::int AS usage, count(c.id) FILTER (WHERE c.sido = $2)::int AS sido
         FROM generate_series(date_trunc('quarter', now() AT TIME ZONE 'Asia/Seoul') - interval '21 months',
                              date_trunc('quarter', now() AT TIME ZONE 'Asia/Seoul'), interval '3 months') AS s(d)
         LEFT JOIN competitions c ON c.dup_of IS NULL AND c.notice_date >= s.d AND c.notice_date < s.d + interval '3 months'
        GROUP BY s.d ORDER BY s.d`,
      [me.usage, me.sido],
    ),
    me.usage
      ? q<InsightRecent>(`SELECT ${RECENT_COLS} FROM competitions c WHERE ${base} AND c.usage = $2 ORDER BY c.notice_date DESC NULLS LAST, c.id DESC LIMIT 5`, [id, me.usage])
      : [],
    me.sido
      ? q<InsightRecent>(`SELECT ${RECENT_COLS} FROM competitions c WHERE ${base} AND c.sido = $2 ORDER BY c.notice_date DESC NULLS LAST, c.id DESC LIMIT 5`, [id, me.sido])
      : [],
    q<{ rank_sn: number; company: string | null }>(`SELECT rank_sn, company FROM competition_winners WHERE competition_id = $1 ORDER BY rank_sn`, [id]),
    q<Record<string, unknown>>(
      `WITH ${RANKED_SQL} SELECT r.*, pv.site AS site_avg FROM ranked r JOIN pv USING (judge_no)
        WHERE r.judge_no IN (SELECT judge_no FROM competition_jurors WHERE competition_id = $1)`,
      [id],
    ),
    q<Record<string, unknown>>(
      `WITH ${RANKED_SQL} SELECT ${PCT_KEYS.map((k) => `avg(r.p_${k}) AS p_${k}`).join(", ")}
         FROM competition_jurors j JOIN ranked r USING (judge_no) JOIN competitions c ON c.id = j.competition_id AND c.dup_of IS NULL
        WHERE NOT j.reserve AND j.competition_id <> $1`,
      [id],
    ),
    q<Record<string, unknown>>(
      `WITH ${RANKED_SQL.replace(/,\s*ranked AS[\s\S]*$/, "")},
         me AS (SELECT CASE WHEN c.scale_m2 BETWEEN 10 AND 2e6 THEN c.scale_m2 END AS scale, ${SITE_SQL} AS site, ${FEE_SQL} AS fee, ${COST_SQL} AS cost
                  FROM competitions c WHERE c.id = $1)
       SELECT ${["scale", "site", "fee", "cost"]
         .map((k) => `CASE WHEN me.${k} IS NOT NULL THEN (SELECT count(*) FILTER (WHERE pv.${k} < me.${k})::float / nullif(count(pv.${k}), 0) FROM pv) END AS p_${k}`)
         .join(", ")}
         FROM me`,
      [id],
    ),
  ]);

  const LABEL = { all: "전체 공모", method: `${me.method ?? ""} 공모`, usage: `${me.usage ?? ""} 분야` } as const;
  const order = ["all", "method", "usage"] as const;
  return {
    files: Array.isArray(me.files) ? me.files.filter((f) => f && f.url && /^https?:\/\//.test(f.url)) : [],
    org: { count: orgCount[0]?.n ?? 0, recent: orgRecent },
    jurors: jurors.map((r) => ({
      judge_no: String(r.judge_no),
      appoint: Number(r.appoint),
      reserve: Number(r.reserve),
      total: Number(r.total),
      same_sido: Number(r.same_sido),
      same_usage: Number(r.same_usage),
      sido_count: Number(r.sido_count),
      main_sido: (r.main_sido as string | null) ?? null,
      top_usage_n: Number(r.top_usage_n ?? 0),
      avg_scale: num(r.avg_scale),
      avg_fee: num(r.avg_fee),
      avg_cost: num(r.avg_cost),
    })),
    jurorAvg: { appoint: num(jurorAvg[0]?.appoint), sido_count: num(jurorAvg[0]?.sido_count) },
    pct: {
      jurors: pctRows.map((r) => ({ judge_no: String(r.judge_no), ...pick(r) })),
      other: pick(pctOther[0] ?? {}),
      mine: pick(pctMine[0] ?? {}),
      site: Object.fromEntries(pctRows.map((r) => [String(r.judge_no), num(r.site_avg)])),
    },
    winners: winners.map((w) => ({
      rank_sn: w.rank_sn,
      firms: (w.company ?? "")
        .split(/\s*[,+&/]\s*/)
        .map((s) => s.trim())
        .filter((s) => s && !JUNK.has(s.toLowerCase()))
        .map((name) => ({ name, key: nameKey(name) }))
        .filter((f) => f.key.length >= 2),
    })),
    prepDays: num(me.prep),
    groups: order
      .map((k) => groups.find((g) => g.key === k))
      .filter((g): g is Record<string, unknown> => Boolean(g))
      .map(
        (g): InsightGroup => ({
          key: g.key as InsightGroup["key"],
          label: LABEL[g.key as InsightGroup["key"]],
          n: Number(g.n),
          scale: num(g.scale),
          fee: num(g.fee),
          cost: num(g.cost),
          fee_m2: num(g.fee_m2),
          cost_m2: num(g.cost_m2),
          prep: num(g.prep),
        }),
      ),
    quarters,
    recentUsage,
    recentSido,
  };
}
