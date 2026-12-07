// 건축 설계공모 조회 (DB에서 읽음): /api/competitions?status=ongoing&q=도서관&juror=김&sido=서울특별시&page=1
// export=1 이면 엑셀용으로 최대 5천 건을 돌려준다.
import { NextResponse, type NextRequest } from "next/server";
import { dbConfigured } from "@/lib/server/db";
import { exportCompetitions, listCompetitions, parseQuery } from "@/lib/server/competitions/query";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!dbConfigured()) {
    return NextResponse.json({ error: { kind: "api", message: "DB가 연결되지 않았습니다(DATABASE_URL 없음)." } }, { status: 503 });
  }
  const p = request.nextUrl.searchParams;
  const f = parseQuery(p);
  try {
    if (p.get("export") === "1") return NextResponse.json(await exportCompetitions(f));
    return NextResponse.json(await listCompetitions(f));
  } catch (e) {
    const msg = (e as Error).message;
    console.error("설계공모 조회 실패:", msg);
    const notReady = /relation .* does not exist/.test(msg);
    return NextResponse.json(
      { error: { kind: "api", message: notReady ? "설계공모 DB가 아직 만들어지지 않았습니다(수집 전)." : "설계공모를 조회하지 못했습니다." } },
      { status: 500 },
    );
  }
}
