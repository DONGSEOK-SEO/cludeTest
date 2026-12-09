// 심사위원 한 명의 상세·관계 데이터: /api/juries/detail?no=<심사위원 번호>
import { NextResponse, type NextRequest } from "next/server";
import { dbConfigured } from "@/lib/server/db";
import { jurorDetail } from "@/lib/server/competitions/jurors";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: { kind: "api", message: "DB가 연결되지 않았습니다(DATABASE_URL 없음)." } }, { status: 503 });
  try {
    const d = await jurorDetail(request.nextUrl.searchParams.get("no") ?? "");
    if (!d) return NextResponse.json({ error: { kind: "input", message: "해당 심사위원 기록이 없습니다." } }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    console.error("심사위원 상세 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "심사위원 정보를 불러오지 못했습니다." } }, { status: 500 });
  }
}
