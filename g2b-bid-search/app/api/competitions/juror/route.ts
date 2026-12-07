// 심사위원 한 명의 심사 참여 공모 목록: /api/competitions/juror?no=<건축HUB 심사위원 번호>
import { NextResponse, type NextRequest } from "next/server";
import { jurorHistory } from "@/lib/server/competitions/query";

export async function GET(request: NextRequest) {
  try {
    const h = await jurorHistory(request.nextUrl.searchParams.get("no") ?? "");
    if (!h) return NextResponse.json({ error: { kind: "input", message: "해당 심사위원 기록이 없습니다." } }, { status: 404 });
    return NextResponse.json(h);
  } catch (e) {
    console.error("심사위원 이력 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "심사위원 이력을 불러오지 못했습니다." } }, { status: 500 });
  }
}
