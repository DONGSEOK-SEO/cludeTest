// 디딤돌 수집 (관리용, Authorization: Bearer CRON_SECRET). 처음 백필할 때 수동으로 여러 번 불러도 된다(이미 받은 과제는 갱신만 됨).
import { NextResponse } from "next/server";
import { checkSecret, collectAll } from "@/lib/server/didimdol/jobs";

export const maxDuration = 300;

export async function POST(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const result = await collectAll("manual", 280_000);
    return NextResponse.json(result, { status: result.ok ? 200 : 207 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
