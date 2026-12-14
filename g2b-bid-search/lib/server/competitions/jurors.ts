// 심사위원 목록·상세(스코어러 '심사위원' 화면과 같은 꼴). DB에서만 읽는다.
// 사람 구분: competition_jurors.judge_no (건축HUB 심사위원 번호, 세움터·나라장터는 건축HUB에 같은 이름이 한 명뿐이면 그 번호, 아니면 이름으로 만든 번호)
// 통계는 이 DB가 모은 공모 안에서만 센다. 공고 취소·재공고, 불참·회피, 수집 누락 등으로 실제 심사 횟수와 다를 수 있다.
import "server-only";
import type { CompetitionItem, JurorCount, JurorDetail, JurorListResult, JurorListRow, JurorQuery } from "../../competition-types";
import { q } from "../db";
import { archActFromText } from "./archAct";
import { PHASE_SQL, withUrl } from "./query";
import { FIRMS, ensureOffices } from "./architects";

/** 시도 이름을 짧은 꼴로("충청남도"→"충남", "제주특별자치도"→"제주"). 통합시("전남광주…")는 두 지역 모두와 같다고 본다 */
const SIDO_SHORT: [RegExp, string][] = [
  [/^충청북|^충북/, "충북"], [/^충청남|^충남/, "충남"], [/^전라북|^전북/, "전북"], [/^전남광주/, "전남광주"], [/^전라남|^전남/, "전남"],
  [/^경상북|^경북/, "경북"], [/^경상남|^경남/, "경남"],
];
export function sidoShort(v: string | null | undefined): string | null {
  const t = (v ?? "").trim().split(/\s+/)[0] ?? "";
  if (!t) return null;
  for (const [re, k] of SIDO_SHORT) if (re.test(t)) return k;
  return t.slice(0, 2);
}
const sameSido = (a: string | null, b: string | null) =>
  !!a && !!b && (a === b || (a === "전남광주" && (b === "전남" || b === "광주")) || (b === "전남광주" && (a === "전남" || a === "광주")));

const PAGE_SIZE = 50;
const TODAY = `(now() AT TIME ZONE 'Asia/Seoul')::date`;
const like = (v: string) => `%${v.replace(/[%_\\]/g, "\\$&")}%`;
export const JUDGE_NO = /^[0-9a-zA-Z-]{4,64}$/;
/** 이름 대신 들어온 자리표시(건축HUB '미지정' 등): 사람이 아니라 목록·관계에서 뺀다 */
const NO_NAME = `'미지정', '미정', '미공개', '비공개', '추후공개', '추후 공개', '-'`;

export function parseJurorQuery(p: URLSearchParams): JurorQuery {
  const sort = p.get("sort");
  return {
    q: (p.get("q") ?? "").trim().slice(0, 60),
    sort: sort === "count" || sort === "m12" ? sort : "recent",
    page: Math.max(1, Math.floor(Number(p.get("page")) || 1)),
  };
}

const ORDER: Record<JurorQuery["sort"], string> = {
  recent: "l.notice_date DESC NULLS LAST, a.appoint DESC, l.name",
  count: "a.appoint DESC, a.reserve DESC, l.name",
  m12: "a.m12 DESC, a.appoint DESC, l.name",
};

export async function listJurors(f: JurorQuery): Promise<JurorListResult> {
  const params: unknown[] = [];
  let filter = "";
  if (f.q) {
    params.push(like(f.q));
    filter = `WHERE l.name ILIKE $1 OR o.org ILIKE $1`;
  }
  const rows = await q<JurorListRow & { total: string }>(
    `WITH base AS (
       SELECT j.judge_no, j.name, j.org, j.reserve, c.id AS cid, c.notice_date, c.notice_at, to_char(c.review_date, 'YYYY-MM-DD') AS review_date,
              c.title, c.sido, c.method, c.arch_act, c.usage, c.status, ${PHASE_SQL} AS phase
         FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id
        WHERE c.dup_of IS NULL AND j.name NOT IN (${NO_NAME})),
     a AS (
       SELECT judge_no,
              count(*) FILTER (WHERE NOT reserve)::int AS appoint,
              count(*) FILTER (WHERE reserve)::int AS reserve,
              count(*) FILTER (WHERE NOT reserve AND notice_date > ${TODAY} - interval '12 months')::int AS m12,
              count(*) FILTER (WHERE NOT reserve AND notice_date > ${TODAY} - interval '6 months')::int AS m6,
              count(*) FILTER (WHERE NOT reserve AND notice_date > ${TODAY} - interval '3 months')::int AS m3,
              count(*) FILTER (WHERE NOT reserve AND notice_date > ${TODAY} - interval '1 month')::int AS m1
         FROM base GROUP BY judge_no),
     l AS (SELECT DISTINCT ON (judge_no) * FROM base ORDER BY judge_no, notice_date DESC NULLS LAST, cid DESC),
     o AS (SELECT DISTINCT ON (judge_no) judge_no, org FROM base WHERE org IS NOT NULL ORDER BY judge_no, notice_date DESC NULLS LAST, cid DESC)
     SELECT a.judge_no, l.name, o.org, a.appoint, a.reserve, a.m12, a.m6, a.m3, a.m1,
            l.cid::text AS last_id, l.title AS last_title, l.notice_at AS last_notice, l.review_date AS last_review, l.phase AS last_phase,
            l.status AS last_status, l.sido AS last_sido, l.method AS last_method, l.arch_act AS last_act, l.usage AS last_usage,
            count(*) OVER () AS total
       FROM a JOIN l USING (judge_no) LEFT JOIN o USING (judge_no)
       ${filter}
      ORDER BY ${ORDER[f.sort]}
      LIMIT ${PAGE_SIZE} OFFSET ${(f.page - 1) * PAGE_SIZE}`,
    params,
  );
  return {
    rows: rows.map((r) => {
      const { total, ...rest } = r;
      void total;
      return { ...rest, last_act: rest.last_act ?? archActFromText(rest.last_title) };
    }),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    size: PAGE_SIZE,
  };
}

type DetailRow = Omit<CompetitionItem, "url"> & {
  reserve: boolean;
  j_name: string;
  j_org: string | null;
  j_position: string | null;
  j_fields: string[] | null;
  jurors: { judge_no: string; name: string; reserve: boolean }[];
};

const counts = (vals: (string | null)[]): JurorCount[] => {
  const m = new Map<string, number>();
  for (const v of vals) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
};

export async function jurorDetail(judgeNo: string): Promise<JurorDetail | null> {
  if (!JUDGE_NO.test(judgeNo)) return null;
  await ensureOffices().catch(() => null);
  const [rows, co, wins, firmRows, ref] = await Promise.all([
    q<DetailRow>(
      `SELECT c.id::text AS id, c.source, c.pbp_no, c.cycl, c.title, c.org_name, c.notice_at, to_char(c.review_date, 'YYYY-MM-DD') AS review_date,
              c.status, ${PHASE_SQL} AS phase, c.has_result, c.link_url, c.sido, c.method, c.arch_act, c.usage,
              c.scale_m2, coalesce(c.construct_cost, c.total_cost) AS construct_cost, c.design_fee,
              (SELECT w.company FROM competition_winners w WHERE w.competition_id = c.id ORDER BY w.is_winner DESC, w.rank_sn LIMIT 1) AS winner_company,
              j.reserve, j.name AS j_name, j.org AS j_org, j.position AS j_position, j.fields AS j_fields,
              (SELECT coalesce(json_agg(json_build_object('judge_no', x.judge_no, 'name', x.name, 'reserve', x.reserve) ORDER BY x.reserve, x.ord), '[]')
                 FROM competition_jurors x WHERE x.competition_id = c.id) AS jurors
         FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id
        WHERE j.judge_no = $1 AND c.dup_of IS NULL
        ORDER BY c.notice_date DESC NULLS LAST, c.id DESC`,
      [judgeNo],
    ),
    q<{ judge_no: string; name: string; org: string | null; n: number }>(
      `SELECT o.judge_no, mode() WITHIN GROUP (ORDER BY o.name) AS name,
              (array_agg(o.org ORDER BY c.notice_date DESC NULLS LAST) FILTER (WHERE o.org IS NOT NULL))[1] AS org,
              count(DISTINCT c.id)::int AS n
         FROM competition_jurors me
         JOIN competitions c ON c.id = me.competition_id AND c.dup_of IS NULL
         JOIN competition_jurors o ON o.competition_id = me.competition_id AND o.judge_no <> me.judge_no AND o.name NOT IN (${NO_NAME})
        WHERE me.judge_no = $1
        GROUP BY o.judge_no
        ORDER BY n DESC, name`,
      [judgeNo],
    ),
    q<{ company: string; win: number; prize: number }>(
      `SELECT btrim(w.company) AS company,
              count(DISTINCT c.id) FILTER (WHERE w.is_winner)::int AS win,
              count(DISTINCT c.id) FILTER (WHERE NOT w.is_winner)::int AS prize
         FROM competition_jurors me
         JOIN competitions c ON c.id = me.competition_id AND c.dup_of IS NULL
         JOIN competition_winners w ON w.competition_id = c.id
        WHERE me.judge_no = $1 AND coalesce(btrim(w.company), '') <> ''
        GROUP BY btrim(w.company)`,
      [judgeNo],
    ),
    // 사무소별(공동 응모는 나눔) 당선·입상과 그 공모 지역, 협회 주소
    q<{ akey: string; name: string; address: string | null; is_winner: boolean; sido: string | null }>(
      `WITH f AS (${FIRMS})
       SELECT DISTINCT ON (f.akey, f.cid) f.akey, f.name, o.address, f.is_winner, c.sido
         FROM f JOIN competitions c ON c.id = f.cid
         JOIN competition_jurors me ON me.competition_id = f.cid AND me.judge_no = $1
         LEFT JOIN architect_offices o ON o.akey = f.akey AND o.status = 'ok'
        ORDER BY f.akey, f.cid, f.is_winner DESC`,
      [judgeNo],
    ).catch(() => []),
    q<{ area: string | null; cpm: string | null; fpm: string | null }>(
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY scale_m2) AS area,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY coalesce(construct_cost, total_cost) / scale_m2) FILTER (WHERE coalesce(construct_cost, total_cost) > 0) AS cpm,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY design_fee / scale_m2) FILTER (WHERE design_fee > 0) AS fpm
         FROM competitions WHERE dup_of IS NULL AND scale_m2 >= 30`,
    ),
  ]);
  // 사무소별로 모은다: 이름은 가장 자주 쓴 표기
  const firmMap = new Map<string, { key: string; names: Map<string, number>; sido: string | null; win: number; prize: number; winSame: number; prizeSame: number }>();
  for (const f of firmRows) {
    const e = firmMap.get(f.akey) ?? { key: f.akey, names: new Map(), sido: null, win: 0, prize: 0, winSame: 0, prizeSame: 0 };
    e.names.set(f.name, (e.names.get(f.name) ?? 0) + 1);
    e.sido ??= sidoShort(f.address);
    const same = sameSido(sidoShort(f.address), sidoShort(f.sido));
    if (f.is_winner) {
      e.win++;
      if (same) e.winSame++;
    } else {
      e.prize++;
      if (same) e.prizeSame++;
    }
    firmMap.set(f.akey, e);
  }
  const firms = [...firmMap.values()]
    .map(({ names, ...e }) => ({ ...e, name: [...names.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.win + b.prize - (a.win + a.prize) || b.win - a.win || a.name.localeCompare(b.name));
  const num = (v: string | null | undefined) => (v == null ? null : Number(v));
  if (!rows.length) return null;
  const top = rows[0];
  const orgs = [...new Set(rows.map((r) => r.j_org).filter((x): x is string => Boolean(x)))];
  const byN = (a: { n: number; company: string }, b: { n: number; company: string }) => b.n - a.n || a.company.localeCompare(b.company);
  return {
    juror: {
      judge_no: judgeNo,
      name: top.j_name,
      org: orgs[0] ?? null,
      orgs,
      position: rows.find((r) => r.j_position)?.j_position ?? null,
      fields: rows.find((r) => r.j_fields?.length)?.j_fields ?? [],
    },
    stats: {
      appoint: rows.filter((r) => !r.reserve).length,
      reserve: rows.filter((r) => r.reserve).length,
      sidos: counts(rows.map((r) => r.sido)),
      usages: counts(rows.map((r) => r.usage)),
      methods: counts(rows.map((r) => r.method)),
    },
    coJurors: co.slice(0, 200),
    coJurorTotal: co.length,
    winners: wins.filter((w) => w.win > 0).map((w) => ({ company: w.company, n: w.win })).sort(byN),
    prizes: wins.filter((w) => w.prize > 0).map((w) => ({ company: w.company, n: w.prize })).sort(byN),
    firms,
    scaleRef: { area: num(ref[0]?.area), costPerM2: num(ref[0]?.cpm), feePerM2: num(ref[0]?.fpm) },
    rows: rows.map((r) => {
      const it = withUrl(r);
      return {
        id: it.id,
        source: it.source,
        title: it.title,
        org_name: it.org_name,
        notice_at: it.notice_at,
        review_date: it.review_date,
        status: it.status,
        phase: it.phase,
        sido: it.sido,
        method: it.method,
        arch_act: it.arch_act,
        usage: it.usage,
        winner_company: it.winner_company,
        scale_m2: r.scale_m2,
        construct_cost: r.construct_cost,
        design_fee: r.design_fee,
        url: it.url,
        reserve: r.reserve,
        jurors: r.jurors,
      };
    }),
  };
}
