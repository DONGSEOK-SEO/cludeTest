// 건축가(건축사사무소) 목록·상세(스코어러 '건축가' 화면과 같은 꼴). 입상 기록은 DB의 당선·입상 업체(competition_winners)에서 센다.
// - 사무소 구분: 업체 이름에서 회사 형태((주)·주식회사 등)·띄어쓰기·기호를 뺀 값(key). 공동 응모("A, B" / "A + B")는 나눠서 각각 센다
// - 입상 범위: 건축HUB 공모는 입상작 전체, 세움터·프로젝트 서울 공모는 당선작(1등)만 공개돼 있다
// - 대표 건축사·주소·전화: 대한건축사협회 건축사검색(kira.ts)에서 찾아 architect_offices에 둔다(상세를 열 때 없으면 바로 찾고, 매일 수집 때 조금씩 채움)
import "server-only";
import type { ArchitectDetail, ArchitectListResult, ArchitectListRow, ArchitectOffice, ArchitectQuery, CompetitionItem, JurorCount } from "../../competition-types";
import { q } from "../db";
import { archActFromText } from "./archAct";
import { nameKey, pickOffice, searchOffices, searchTerms, type KiraRow } from "./kira";
import { PHASE_SQL, withUrl } from "./query";

const PAGE_SIZE = 50;
const TODAY = `(now() AT TIME ZONE 'Asia/Seoul')::date`;
const like = (v: string) => `%${v.replace(/[%_\\]/g, "\\$&")}%`;
/** kira.ts nameKey와 같은 규칙 */
const NAME_KEY_SQL = (col: string) =>
  `lower(regexp_replace(regexp_replace(${col}, '\\(주\\)|㈜|주식회사|\\(유\\)|유한회사|\\(합\\)|합자회사|\\(사\\)|\\(재\\)', '', 'g'), '[^0-9A-Za-z가-힣]', '', 'g'))`;
/** 당선·입상 업체를 사무소 하나씩 펼친 줄 */
export const FIRMS = `
  SELECT w.competition_id AS cid, w.rank_sn, w.award, w.is_winner, w.designer, btrim(x.nm) AS name, ${NAME_KEY_SQL("x.nm")} AS akey
    FROM competition_winners w
    JOIN competitions c ON c.id = w.competition_id AND c.dup_of IS NULL
    CROSS JOIN LATERAL regexp_split_to_table(coalesce(w.company, ''), '\\s*[,+&/]\\s*') AS x(nm)
   WHERE btrim(x.nm) <> '' AND lower(btrim(x.nm)) NOT IN ('null', '-', '없음', '해당없음')`;
const JUNK = new Set(["null", "없음", "해당없음"]);
export const ARCH_KEY = /^[0-9a-z가-힣]{2,80}$/;

let ready: Promise<unknown> | null = null;
export function ensureOffices() {
  ready ??= q(`
    CREATE TABLE IF NOT EXISTS architect_offices (
      akey        TEXT PRIMARY KEY,       -- 이름을 맞춘 값(architects.ts NAME_KEY_SQL)
      status      TEXT NOT NULL,          -- ok(찾음) / none(협회에 없음) / ambiguous(같은 이름 여럿) / error(조회 실패)
      ceo         TEXT,                   -- 협회 등록 건축사(대표)
      office      TEXT,                   -- 협회 등록 사무소명
      address     TEXT,
      tel         TEXT,
      candidates  JSONB,                  -- 고르지 못한 후보 [{ceo, office, address}]
      checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export function parseArchitectQuery(p: URLSearchParams): ArchitectQuery {
  const sort = p.get("sort");
  return {
    q: (p.get("q") ?? "").trim().slice(0, 60),
    sort: sort === "count" || sort === "m12" || sort === "win" ? sort : "recent",
    page: Math.max(1, Math.floor(Number(p.get("page")) || 1)),
  };
}

const ORDER: Record<ArchitectQuery["sort"], string> = {
  recent: "l.notice_date DESC NULLS LAST, a.prize DESC, l.name",
  count: "a.prize DESC, a.win DESC, l.name",
  win: "a.win DESC, a.prize DESC, l.name",
  m12: "a.m12 DESC, a.prize DESC, l.name",
};

/** 주소에서 '시도 시군구'만 */
const shortAddr = (a: string | null) => (a ? a.split(" ").slice(0, 2).join(" ") : null);

export async function listArchitects(f: ArchitectQuery): Promise<ArchitectListResult> {
  await ensureOffices();
  const params: unknown[] = [];
  let filter = "";
  if (f.q) {
    params.push(like(f.q), like(nameKey(f.q) || f.q));
    filter = `WHERE EXISTS (SELECT 1 FROM base b WHERE b.akey = a.akey AND (b.name ILIKE $1 OR b.akey LIKE $2))`;
  }
  const rows = await q<Omit<ArchitectListRow, "office_sido"> & { address: string | null; total: string }>(
    `WITH f AS (${FIRMS}),
     base AS (
       SELECT DISTINCT ON (f.akey, c.id) f.akey, f.name, f.award, f.is_winner, c.id AS cid, c.notice_date, c.notice_at,
              to_char(c.review_date, 'YYYY-MM-DD') AS review_date, c.title, c.sido, c.method, c.arch_act, c.usage, c.status, ${PHASE_SQL} AS phase
         FROM f JOIN competitions c ON c.id = f.cid
        WHERE length(f.akey) >= 2
        ORDER BY f.akey, c.id, f.is_winner DESC, f.rank_sn),
     a AS (
       SELECT akey,
              count(*) FILTER (WHERE is_winner)::int AS win,
              count(*)::int AS prize,
              count(*) FILTER (WHERE notice_date > ${TODAY} - interval '12 months')::int AS m12,
              count(*) FILTER (WHERE notice_date > ${TODAY} - interval '6 months')::int AS m6,
              count(*) FILTER (WHERE notice_date > ${TODAY} - interval '3 months')::int AS m3,
              count(*) FILTER (WHERE notice_date > ${TODAY} - interval '1 month')::int AS m1,
              mode() WITHIN GROUP (ORDER BY name) AS name
         FROM base GROUP BY akey),
     l AS (SELECT DISTINCT ON (akey) * FROM base ORDER BY akey, notice_date DESC NULLS LAST, cid DESC),
     -- 카테고리: 최근 공모에 주용도가 없으면 주용도가 있는 가장 최근 공모의 것(2026-12-15)
     u AS (SELECT DISTINCT ON (akey) akey, usage FROM base WHERE usage IS NOT NULL ORDER BY akey, notice_date DESC NULLS LAST, cid DESC)
     SELECT a.akey AS key, a.name, a.win, a.prize, a.m12, a.m6, a.m3, a.m1, o.address,
            l.cid::text AS last_id, l.title AS last_title, l.award AS last_award, l.is_winner AS last_win, l.notice_at AS last_notice,
            l.review_date AS last_review, l.phase AS last_phase, l.status AS last_status, l.sido AS last_sido, l.method AS last_method,
            l.arch_act AS last_act, coalesce(l.usage, u.usage) AS last_usage,
            count(*) OVER () AS total
       FROM a JOIN l USING (akey) LEFT JOIN u USING (akey) LEFT JOIN architect_offices o ON o.akey = a.akey AND o.status = 'ok'
       ${filter}
      ORDER BY ${ORDER[f.sort]}
      LIMIT ${PAGE_SIZE} OFFSET ${(f.page - 1) * PAGE_SIZE}`,
    params,
  );
  return {
    rows: rows.map((r) => {
      const { total, address, ...rest } = r;
      void total;
      return { ...rest, office_sido: shortAddr(address), last_act: rest.last_act ?? archActFromText(rest.last_title) };
    }),
    total: Number(rows[0]?.total ?? 0),
    page: f.page,
    size: PAGE_SIZE,
  };
}

type OfficeRow = { status: ArchitectOffice["status"]; ceo: string | null; office: string | null; address: string | null; tel: string | null; candidates: KiraRow[] | null; checked_at: string };

const toOffice = (o: OfficeRow | undefined): ArchitectOffice | null =>
  o
    ? {
        status: o.status,
        ceo: o.ceo,
        office: o.office,
        address: o.address,
        tel: o.tel,
        candidates: (o.candidates ?? []).map((c) => ({ ceo: c.ceo, office: c.office, address: c.address })),
        checked_at: o.checked_at,
      }
    : null;

/** 협회에서 찾아 저장한다. 실패하면 error로 남겨 다음에 다시 찾는다 */
async function lookupAndStore(akey: string, names: string[], designers: string[], sidos: string[]) {
  const terms = [...new Set(names.flatMap(searchTerms))].slice(0, 4);
  let status: ArchitectOffice["status"] = "none";
  let row: KiraRow | null = null;
  let candidates: KiraRow[] = [];
  try {
    for (const t of terms) {
      const m = pickOffice(akey, await searchOffices(t), designers, sidos);
      if (m.status !== "none") {
        ({ status, row, candidates } = m);
        break;
      }
    }
  } catch (e) {
    status = "error";
    console.error("협회 조회 실패:", akey, (e as Error).message);
  }
  await q(
    `INSERT INTO architect_offices (akey, status, ceo, office, address, tel, candidates, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, now())
     ON CONFLICT (akey) DO UPDATE SET status = EXCLUDED.status, ceo = EXCLUDED.ceo, office = EXCLUDED.office, address = EXCLUDED.address,
       tel = EXCLUDED.tel, candidates = EXCLUDED.candidates, checked_at = now()`,
    [akey, status, row?.ceo ?? null, row?.office ?? null, row?.address ?? null, row?.tel ?? null, JSON.stringify(candidates.map((c) => ({ ceo: c.ceo, office: c.office, address: c.address })))],
  );
}

/** 다시 찾을 때: 조회 실패는 하루, 여럿은 7일, 못 찾음은 30일, 찾은 것은 180일 지나면. 못 찾음·여럿 중 12-15 규칙 보완(같은 주소 묶기·검색어 추가) 전에 찾은 것도 다시 */
const STALE_SQL = `(o.akey IS NULL
   OR (o.status = 'error' AND o.checked_at < now() - interval '1 day')
   OR (o.status = 'ambiguous' AND (o.checked_at < now() - interval '7 days' OR o.checked_at < '2026-12-15 09:00+00'))
   OR (o.status = 'none' AND (o.checked_at < now() - interval '30 days' OR o.checked_at < '2026-12-15 09:00+00'))
   OR (o.status = 'ok' AND o.checked_at < now() - interval '180 days'))`;

/** 매일 수집 때 남는 시간에 입상 많은 사무소부터 협회 정보를 채운다 */
export async function fillArchitectOffices(budgetMs: number, max = 400) {
  const until = Date.now() + budgetMs;
  await ensureOffices();
  const todo = await q<{ akey: string; names: string[]; designers: string[]; sidos: string[] }>(
    `WITH f AS (${FIRMS})
     SELECT f.akey, array_agg(DISTINCT f.name) AS names, array_remove(array_agg(DISTINCT f.designer), NULL) AS designers,
            array_remove(array_agg(c.sido ORDER BY c.sido), NULL) AS sidos
       FROM f JOIN competitions c ON c.id = f.cid
       LEFT JOIN architect_offices o ON o.akey = f.akey
      WHERE length(f.akey) >= 2 AND ${STALE_SQL}
      GROUP BY f.akey
      ORDER BY count(DISTINCT f.cid) DESC, f.akey
      LIMIT ${max}`,
  );
  let done = 0;
  const tally: Record<string, number> = {};
  for (const t of todo) {
    if (Date.now() > until) break;
    await lookupAndStore(t.akey, t.names, t.designers, bySido(t.sidos));
    done++;
    await new Promise((r) => setTimeout(r, 300)); // 협회 사이트에 부담 주지 않게
  }
  for (const r of await q<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM architect_offices GROUP BY status`)) tally[r.status] = r.n;
  return { checked: done, waiting: Math.max(0, todo.length - done), offices: tally };
}

/** 시·도 목록을 많은 순으로 */
const bySido = (sidos: string[]) => counts(sidos).map((c) => c.key);

const counts = (vals: (string | null)[]): JurorCount[] => {
  const m = new Map<string, number>();
  for (const v of vals) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
};

type DetailRow = Omit<CompetitionItem, "url"> & {
  award: string | null;
  is_winner: boolean;
  designer: string | null;
  firm_name: string;
  prizes: { rank_sn: number; award: string | null; company: string | null }[];
  jurors: { judge_no: string; name: string; reserve: boolean }[];
};

/** 전체 공모의 규모 중앙값(연면적, ㎡당 공사비·설계비): 심사위원·건축가 상세 그래프의 참고선. 세움터 공사비는 total_cost에만 있다. */
export async function scaleRefAll(): Promise<{ area: number | null; costPerM2: number | null; feePerM2: number | null }> {
  const r = (
    await q<{ area: string | null; cpm: string | null; fpm: string | null }>(
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY scale_m2) AS area,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY coalesce(construct_cost, total_cost) / scale_m2) FILTER (WHERE coalesce(construct_cost, total_cost) > 0) AS cpm,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY design_fee / scale_m2) FILTER (WHERE design_fee > 0) AS fpm
         FROM competitions WHERE dup_of IS NULL AND scale_m2 >= 30`,
    ).catch(() => [])
  )[0];
  const num = (v: string | null | undefined) => (v == null ? null : Number(v));
  return { area: num(r?.area), costPerM2: num(r?.cpm), feePerM2: num(r?.fpm) };
}

export async function architectDetail(akey: string): Promise<ArchitectDetail | null> {
  if (!ARCH_KEY.test(akey)) return null;
  await ensureOffices();
  const rows = await q<DetailRow>(
    `WITH f AS (${FIRMS}),
     mine AS (SELECT DISTINCT ON (cid) * FROM f WHERE akey = $1 ORDER BY cid, is_winner DESC, rank_sn)
     SELECT c.id::text AS id, c.source, c.pbp_no, c.cycl, c.title, c.org_name, c.notice_at, to_char(c.review_date, 'YYYY-MM-DD') AS review_date,
            c.status, ${PHASE_SQL} AS phase, c.has_result, c.link_url, c.sido, c.method, c.arch_act, c.usage, c.scale_m2, coalesce(c.construct_cost, c.total_cost) AS construct_cost, c.design_fee,
            m.award, m.is_winner, m.designer, m.name AS firm_name,
            (SELECT coalesce(json_agg(json_build_object('rank_sn', w.rank_sn, 'award', w.award, 'company', w.company) ORDER BY w.rank_sn), '[]')
               FROM competition_winners w WHERE w.competition_id = c.id) AS prizes,
            (SELECT coalesce(json_agg(json_build_object('judge_no', x.judge_no, 'name', x.name, 'reserve', x.reserve) ORDER BY x.reserve, x.ord), '[]')
               FROM competition_jurors x WHERE x.competition_id = c.id) AS jurors
       FROM mine m JOIN competitions c ON c.id = m.cid
      ORDER BY c.notice_date DESC NULLS LAST, c.id DESC`,
    [akey],
  );
  if (!rows.length) return null;
  const judgeNos = [...new Set(rows.flatMap((r) => r.jurors.map((j) => j.judge_no)))];
  const [jc, linked, officeRows, scaleRef] = await Promise.all([
    judgeNos.length
      ? q<{ judge_no: string; appoint: number; reserve: number; org: string | null }>(
          `SELECT j.judge_no, count(*) FILTER (WHERE NOT j.reserve)::int AS appoint, count(*) FILTER (WHERE j.reserve)::int AS reserve,
                  (array_agg(j.org ORDER BY c.notice_date DESC NULLS LAST) FILTER (WHERE j.org IS NOT NULL))[1] AS org
             FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id AND c.dup_of IS NULL
            WHERE j.judge_no = ANY($1::text[]) GROUP BY j.judge_no`,
          [judgeNos],
        )
      : Promise.resolve([]),
    q<{ judge_no: string; name: string; appoint: number; reserve: number }>(
      `SELECT j.judge_no, mode() WITHIN GROUP (ORDER BY j.name) AS name,
              count(*) FILTER (WHERE NOT j.reserve)::int AS appoint, count(*) FILTER (WHERE j.reserve)::int AS reserve
         FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id AND c.dup_of IS NULL
        WHERE j.judge_no IN (SELECT judge_no FROM competition_jurors WHERE org IS NOT NULL AND ${NAME_KEY_SQL("org")} = $1)
        GROUP BY j.judge_no ORDER BY appoint DESC`,
      [akey],
    ),
    q<OfficeRow & { stale: boolean }>(`SELECT o.*, o.checked_at::text AS checked_at, ${STALE_SQL} AS stale FROM architect_offices o WHERE o.akey = $1`, [akey]),
    scaleRefAll(),
  ]);
  const names = counts(rows.map((r) => r.firm_name)).map((c) => c.key);
  const designers = [...new Set(rows.map((r) => r.designer).filter((d): d is string => Boolean(d)))];
  let office = officeRows[0];
  if (!office || office.stale) {
    // 상세를 처음 열면 협회에서 바로 찾는다(한두 번 요청)
    await lookupAndStore(akey, names, designers, bySido(rows.map((r) => r.sido).filter((s): s is string => Boolean(s))));
    office = (await q<OfficeRow & { stale: boolean }>(`SELECT o.*, o.checked_at::text AS checked_at, false AS stale FROM architect_offices o WHERE o.akey = $1`, [akey]))[0];
  }
  const jmap = new Map(jc.map((j) => [j.judge_no, j]));

  // 이 사무소가 입상한 공모를 심사한 위원(예비 제외)과 함께 입상한 사무소
  const jl = new Map<string, { judge_no: string; name: string; org: string | null; n: number; win: number }>();
  const co = new Map<string, { key: string; name: string; n: number }>();
  for (const r of rows) {
    for (const j of r.jurors) {
      if (j.reserve) continue;
      const e = jl.get(j.judge_no) ?? { judge_no: j.judge_no, name: j.name, org: jmap.get(j.judge_no)?.org ?? null, n: 0, win: 0 };
      e.n++;
      if (r.is_winner) e.win++;
      jl.set(j.judge_no, e);
    }
    const seen = new Set<string>();
    for (const p of r.prizes) {
      for (const nm of (p.company ?? "").split(/\s*[,+&/]\s*/)) {
        const k = nameKey(nm);
        if (k.length < 2 || JUNK.has(k) || k === akey || seen.has(k)) continue;
        seen.add(k);
        const e = co.get(k) ?? { key: k, name: nm.trim(), n: 0 };
        e.n++;
        co.set(k, e);
      }
    }
  }

  return {
    architect: { key: akey, name: names[0], names, designers },
    office: toOffice(office),
    stats: {
      win: rows.filter((r) => r.is_winner).length,
      prize: rows.length,
      sidos: counts(rows.map((r) => r.sido)),
      usages: counts(rows.map((r) => r.usage)),
      methods: counts(rows.map((r) => r.method)),
      acts: counts(rows.map((r) => r.arch_act ?? archActFromText(r.title))),
    },
    linkedJurors: linked,
    jurorLinks: [...jl.values()].filter((j) => j.n > 0).sort((a, b) => b.n - a.n || b.win - a.win || a.name.localeCompare(b.name)).slice(0, 100),
    coFirms: [...co.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 100),
    scaleRef,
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
        scale_m2: it.scale_m2,
        construct_cost: it.construct_cost,
        design_fee: it.design_fee,
        url: it.url,
        award: r.award,
        is_winner: r.is_winner,
        prizes: r.prizes.map((p) => ({ ...p, key: p.company ? nameKey(p.company.split(/\s*[,+&/]\s*/)[0]) || null : null })),
        jurors: r.jurors.map((j) => ({ ...j, appoint: jmap.get(j.judge_no)?.appoint ?? 0, reserves: jmap.get(j.judge_no)?.reserve ?? 0 })),
      };
    }),
  };
}
