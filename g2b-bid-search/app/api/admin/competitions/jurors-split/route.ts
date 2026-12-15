// 동명이인 심사위원 나누기 (관리용, Authorization: Bearer CRON_SECRET)
// 본문: {"apply": false, "samples": ["이재홍", "이지영"]} — apply=false 면 계획만 세어 돌려준다(표본 포함), true 면 번호를 바꾼다
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { splitJurors } from "@/lib/server/competitions/jurorSplit";

export const maxDuration = 300;

export async function POST(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { apply?: boolean; samples?: string[] };
  const samples = Array.isArray(b.samples) ? b.samples.map(String).map((s) => s.replace(/\s+/g, "")).filter(Boolean).slice(0, 30) : [];
  try {
    return NextResponse.json(await splitJurors(b.apply === true, samples));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
