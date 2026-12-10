// 설계공모 상세 페이지의 분석 자료(심사위원 지표·공모 비교·같은 분야/지역 공모): /api/competitions/insight?id=123
import { NextResponse, type NextRequest } from "next/server";
import { competitionInsight } from "@/lib/server/competitions/insight";

export async function GET(request: NextRequest) {
  try {
    const d = await competitionInsight(request.nextUrl.searchParams.get("id") ?? "");
    if (!d) return NextResponse.json({ error: { kind: "input", message: "해당 설계공모가 없습니다." } }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    console.error("설계공모 분석 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "설계공모 분석 자료를 불러오지 못했습니다." } }, { status: 500 });
  }
}
