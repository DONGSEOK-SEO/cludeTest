// 매일 예약 실행: 세움터 설계공모 전체, 건축HUB 새 공모·바뀐 공모의 상세와 당선작, 나라장터 설계공모 공고를 받고 출처 간 중복을 정리한다.
// Vercel Cron이 Authorization: Bearer CRON_SECRET 을 보낸다. 시간이 모자라면 남은 것은 다음 날 이어서 받는다.
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { runCollect } from "@/lib/server/competitions/jobs";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await runCollect({ budgetMs: 240_000, kind: "daily" });
  return NextResponse.json(result, { status: result.ok ? 200 : 207 });
}
