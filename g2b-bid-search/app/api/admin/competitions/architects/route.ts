// 건축가 사무소 정보(대한건축사협회 대표 건축사·주소) 몰아서 채우기 (관리용, Authorization: Bearer CRON_SECRET)
// 본문(선택): {"sec": 240} — 정해진 시간 동안 입상 많은 사무소부터 찾는다. 남은 것(waiting)이 0이 될 때까지 여러 번 부르면 된다
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { fillArchitectOffices } from "@/lib/server/competitions/architects";

export const maxDuration = 300;

export async function POST(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { sec?: number };
  const sec = Number.isFinite(b.sec) ? Math.min(280, Math.max(5, Number(b.sec))) : 240;
  try {
    return NextResponse.json(await fillArchitectOffices(sec * 1000, 2000));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
