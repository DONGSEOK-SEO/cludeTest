// 디딤돌 R&D 선정기업 조회 (DB에서만 읽음, NTIS 호출 없음)
import "server-only";
import type { DidimdolListResult, DidimdolQuery } from "../../didimdol-types";
import { q } from "../db";

export const EXPORT_LIMIT = 20000;

export function parseQuery(p: URLSearchParams): DidimdolQuery {
  const s = (k: string) => (p.get(k) ?? "").trim();
  const n = Number(s("page"));
  return {
    year: /^\d{4}$/.test(s("year")) ? s("year") : "",
    q: s("q").slice(0, 100),
    track: s("track").slice(0, 60),
    sort: s("sort") === "funds" ? "funds" : "year",
    page: Math.max(1, Number.isFinite(n) && n > 0 ? Math.floor(n) : 1),
  };
}

function where(f: DidimdolQuery) {
  const cond: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    cond.push(sql.replace("?", `$${params.length}`));
  };
  if (f.year) add("project_year = ?", Number(f.year));
  if (f.track) add("track = ?", f.track);
  if (f.q) {
    params.push(`%${f.q.replace(/[%_\\]/g, "\\$&")}%`);
    const i = params.length;
    cond.push(`(title ILIKE $${i} OR company ILIKE $${i} OR manager ILIKE $${i})`);
  }
  return { sql: cond.length ? cond.join(" AND ") : "TRUE", params };
}

const COLS = `id, project_number, title, company, manager, budget_project, bigproject_title, track, ministry, manage_agency,
  project_year, to_char(period_start,'YYYY-MM-DD') AS period_start, to_char(period_end,'YYYY-MM-DD') AS period_end,
  government_funds, total_funds, teaser`;

export async function listDidimdol(f: DidimdolQuery, size = 50): Promise<DidimdolListResult> {
  const w = where(f);
  const order = f.sort === "funds" ? "government_funds DESC NULLS LAST, project_year DESC" : "project_year DESC, id DESC";
  const [rows, [agg], tracks, years, companies, lastRun] = await Promise.all([
    q(`SELECT ${COLS} FROM didimdol_projects WHERE ${w.sql} ORDER BY ${order} LIMIT ${size} OFFSET ${(f.page - 1) * size}`, w.params),
    q<{ n: string; companies: string }>(
      `SELECT count(*) AS n, count(DISTINCT company) AS companies FROM didimdol_projects WHERE ${w.sql}`,
      w.params,
    ),
    q<{ track: string }>(`SELECT DISTINCT track FROM didimdol_projects WHERE track IS NOT NULL ORDER BY track`),
    q<{ project_year: number }>(`SELECT DISTINCT project_year FROM didimdol_projects WHERE project_year IS NOT NULL ORDER BY project_year DESC`),
    q<{ company: string; n: string; total: string | null }>(
      `SELECT company, count(*)::int AS n, coalesce(sum(government_funds),0)::bigint AS total
         FROM didimdol_projects WHERE ${w.sql} AND company IS NOT NULL GROUP BY company ORDER BY n DESC, total DESC LIMIT 100`,
      w.params,
    ),
    q<{ finished_at: string | null; ok: boolean | null; total_hits: number | null }>(
      `SELECT to_char(finished_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') AS finished_at, ok, total_hits
         FROM didimdol_collect_runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1`,
    ),
  ]);
  return {
    rows: rows as DidimdolListResult["rows"],
    total: Number(agg?.n ?? 0),
    page: f.page,
    size,
    companyCount: Number(agg?.companies ?? 0),
    tracks: tracks.map((t) => t.track),
    years: years.map((y) => y.project_year),
    companies: companies.map((c) => ({ company: c.company, n: Number(c.n), totalFunds: Number(c.total ?? 0) })),
    lastCollect: lastRun[0] ?? null,
  };
}

export async function exportDidimdol(f: DidimdolQuery) {
  const w = where(f);
  const rows = await q(
    `SELECT ${COLS} FROM didimdol_projects WHERE ${w.sql} ORDER BY project_year DESC, id DESC LIMIT ${EXPORT_LIMIT + 1}`,
    w.params,
  );
  return { rows: rows.slice(0, EXPORT_LIMIT), truncated: rows.length > EXPORT_LIMIT, limit: EXPORT_LIMIT };
}
