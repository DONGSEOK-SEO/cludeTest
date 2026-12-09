// 매일 예약 실행: 건축가 상세의 대표 건축사·주소를 대한건축사협회 건축사검색에서 찾아 채운다(입상 많은 사무소부터, 약 4분).
// 처음엔 2천여 곳이라 며칠에 걸쳐 채워지고, 그 뒤엔 새 사무소와 오래된 정보만 다시 찾는다. Vercel Cron이 Authorization: Bearer CRON_SECRET 을 보낸다.
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { fillArchitectOffices } from "@/lib/server/competitions/architects";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await fillArchitectOffices(240_000, 1000));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
