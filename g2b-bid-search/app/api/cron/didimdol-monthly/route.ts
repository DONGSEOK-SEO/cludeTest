// 월 1회 예약 실행: NTIS 디딤돌 과제를 다시 받아 새 과제만 넣는다 (선정 결과는 자주 바뀌지 않음)
// Vercel Cron이 Authorization: Bearer CRON_SECRET 을 보낸다.
import { NextResponse } from "next/server";
import { checkSecret, collectAll } from "@/lib/server/didimdol/jobs";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await collectAll("monthly", 280_000);
  return NextResponse.json(result, { status: result.ok ? 200 : 207 });
}
