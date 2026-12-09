// 심사위원 목록 (DB에서 읽음): /api/juries?q=김&sort=recent|count|m12&page=1
import { NextResponse, type NextRequest } from "next/server";
import { dbConfigured } from "@/lib/server/db";
import { listJurors, parseJurorQuery } from "@/lib/server/competitions/jurors";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: { kind: "api", message: "DB가 연결되지 않았습니다(DATABASE_URL 없음)." } }, { status: 503 });
  try {
    return NextResponse.json(await listJurors(parseJurorQuery(request.nextUrl.searchParams)));
  } catch (e) {
    console.error("심사위원 목록 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "심사위원 목록을 불러오지 못했습니다." } }, { status: 500 });
  }
}
