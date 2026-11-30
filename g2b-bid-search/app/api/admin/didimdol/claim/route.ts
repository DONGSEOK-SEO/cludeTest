// 수집 PC가 10분마다 부른다(Authorization: Bearer CRON_SECRET). 대기 중인 [수집] 요청이 있으면 수집 중으로 바꾸고 claim: true
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { claimRequest } from "@/lib/server/didimdol/request";

export async function POST(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ claim: await claimRequest() });
}
