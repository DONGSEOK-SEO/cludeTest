// NTIS 과제 행을 DB에 넣는다 (사업자등록번호는 받지 않고 저장하지 않음)
import "server-only";
import { q } from "../db";
import type { NtisProject } from "./ntis";

const COLS = [
  "project_number", "title", "company", "manager", "budget_project", "bigproject_title", "track",
  "ministry", "manage_agency", "project_year", "period_start", "period_end", "government_funds", "total_funds", "teaser",
] as const;

function row(r: NtisProject): unknown[] {
  return [
    r.projectNumber, r.title, r.company, r.manager, r.budgetProject, r.bigprojectTitle, r.track,
    r.ministry, r.manageAgency, r.projectYear, r.periodStart, r.periodEnd, r.governmentFunds, r.totalFunds, r.teaser,
  ];
}

/** 여러 과제를 한 번에 넣는다. 반환: 새로 들어간 행 수 */
export async function upsertProjects(items: NtisProject[]): Promise<number> {
  if (!items.length) return 0;
  // 같은 과제고유번호가 한 문장 안에 두 번 있으면 Postgres가 거부하므로 먼저 중복을 없앤다
  const byKey = new Map<string, NtisProject>();
  for (const r of items) byKey.set(r.projectNumber, r);
  const rows = [...byKey.values()];
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 300) {
    const chunk = rows.slice(i, i + 300);
    const params: unknown[] = [];
    const values = chunk.map((r, j) => {
      row(r).forEach((v) => params.push(v));
      return `(${COLS.map((_, k) => `$${j * COLS.length + k + 1}`).join(",")})`;
    });
    const res = await q<{ inserted: boolean }>(
      `INSERT INTO didimdol_projects (${COLS.join(",")}) VALUES ${values.join(",")}
       ON CONFLICT (project_number) DO UPDATE SET
         title = EXCLUDED.title, company = EXCLUDED.company, manager = EXCLUDED.manager,
         budget_project = EXCLUDED.budget_project, bigproject_title = EXCLUDED.bigproject_title, track = EXCLUDED.track,
         ministry = EXCLUDED.ministry, manage_agency = EXCLUDED.manage_agency, project_year = EXCLUDED.project_year,
         period_start = EXCLUDED.period_start, period_end = EXCLUDED.period_end,
         government_funds = EXCLUDED.government_funds, total_funds = EXCLUDED.total_funds, teaser = EXCLUDED.teaser,
         fetched_at = now()
       RETURNING (xmax = 0) AS inserted`,
      params,
    );
    inserted += res.filter((r) => r.inserted).length;
  }
  return inserted;
}
