// 설계공모 수집 (관리용, Authorization: Bearer CRON_SECRET). 처음 채울 때 남은 것이 0이 될 때까지 여러 번 부르면 된다.
// 본문(선택): {"g2bDays": 90}
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { runCollect } from "@/lib/server/competitions/jobs";

export const maxDuration = 300;

export async function POST(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { g2bDays?: number };
  const g2bDays = Number.isFinite(b.g2bDays) ? Math.min(365, Math.max(7, Number(b.g2bDays))) : 90;
  const result = await runCollect({ budgetMs: 240_000, kind: "manual", g2bDays });
  return NextResponse.json(result, { status: result.ok ? 200 : 207 });
}
