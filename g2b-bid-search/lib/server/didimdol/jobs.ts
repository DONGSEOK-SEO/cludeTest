// 수집 작업: 관리용 주소와 월 1회 예약 실행이 같이 쓴다. 인증은 contracts 쪽과 같은 CRON_SECRET을 그대로 쓴다.
import "server-only";
import { q } from "../db";
import { fetchProjects } from "./ntis";
import { ensureSchema } from "./schema";
import { upsertProjects } from "./store";

export { checkSecret } from "../contracts/jobs";

/** NTIS를 끝까지 페이지 넘겨가며 받아 DB에 넣는다. 시간 제한(budgetMs)을 넘으면 중단하고 기록만 남긴다 */
export async function collectAll(kind = "manual", budgetMs = 250_000) {
  const started = Date.now();
  await ensureSchema();
  const [run] = await q<{ id: string }>(`INSERT INTO didimdol_collect_runs (kind) VALUES ($1) RETURNING id`, [kind]);
  const PAGE = 300;
  let startPosition = 1;
  let total = 0;
  let fetched = 0;
  let added = 0;
  let ok = true;
  let error: string | undefined;
  try {
    for (;;) {
      const { total: t, items } = await fetchProjects(startPosition, PAGE);
      total = t;
      added += await upsertProjects(items);
      fetched += items.length;
      startPosition += PAGE;
      if (total === 0 || fetched >= total) break;
      if (Date.now() - started > budgetMs) break;
    }
  } catch (e) {
    ok = false;
    error = (e as Error).message;
  }
  const summary = { total, fetched, added, error };
  await q(`UPDATE didimdol_collect_runs SET finished_at = now(), ok = $2, total_hits = $3, summary = $4 WHERE id = $1`, [
    run.id,
    ok,
    total,
    JSON.stringify(summary),
  ]);
  return { ok, ...summary };
}
