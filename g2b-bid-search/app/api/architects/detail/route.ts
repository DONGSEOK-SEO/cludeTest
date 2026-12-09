// 건축가(건축사사무소) 한 곳의 상세: /api/architects/detail?key=<이름 맞춤 값>
// 대한건축사협회 정보가 아직 없으면 이때 협회에서 찾아 저장한다
import { NextResponse, type NextRequest } from "next/server";
import { dbConfigured } from "@/lib/server/db";
import { architectDetail } from "@/lib/server/competitions/architects";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: { kind: "api", message: "DB가 연결되지 않았습니다(DATABASE_URL 없음)." } }, { status: 503 });
  try {
    const d = await architectDetail(request.nextUrl.searchParams.get("key") ?? "");
    if (!d) return NextResponse.json({ error: { kind: "input", message: "해당 건축가의 입상 기록이 없습니다." } }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    console.error("건축가 상세 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "건축가 정보를 불러오지 못했습니다." } }, { status: 500 });
  }
}
