// 설계공모 한 건의 상세(일정·심사위원·당선작): /api/competitions/detail?id=123
import { NextResponse, type NextRequest } from "next/server";
import { competitionDetail } from "@/lib/server/competitions/query";

export async function GET(request: NextRequest) {
  try {
    const d = await competitionDetail(request.nextUrl.searchParams.get("id") ?? "");
    if (!d) return NextResponse.json({ error: { kind: "input", message: "해당 설계공모가 없습니다." } }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    console.error("설계공모 상세 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "설계공모 상세를 불러오지 못했습니다." } }, { status: 500 });
  }
}
