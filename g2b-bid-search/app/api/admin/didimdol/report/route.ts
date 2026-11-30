// 수집 PC가 수집을 마치고 결과를 알린다(Authorization: Bearer CRON_SECRET). 본문 {ok, fetched, total, error?}
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { reportRequest } from "@/lib/server/didimdol/request";

export async function POST(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { ok?: boolean; fetched?: number; total?: number; error?: string };
  return NextResponse.json(await reportRequest(Boolean(b.ok), Number(b.fetched ?? 0), Number(b.total ?? 0), b.error?.slice(0, 300)));
}
