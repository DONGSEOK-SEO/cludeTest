// 건축가(건축사사무소) 목록 (DB에서 읽음): /api/architects?q=이상도시&sort=recent|count|win|m12&page=1
import { NextResponse, type NextRequest } from "next/server";
import { dbConfigured } from "@/lib/server/db";
import { listArchitects, parseArchitectQuery } from "@/lib/server/competitions/architects";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: { kind: "api", message: "DB가 연결되지 않았습니다(DATABASE_URL 없음)." } }, { status: 503 });
  try {
    return NextResponse.json(await listArchitects(parseArchitectQuery(request.nextUrl.searchParams)));
  } catch (e) {
    console.error("건축가 목록 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "건축가 목록을 불러오지 못했습니다." } }, { status: 500 });
  }
}
