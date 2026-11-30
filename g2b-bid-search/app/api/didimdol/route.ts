// 디딤돌 R&D 선정기업 조회 (DB에서 읽음): /api/didimdol?year=2025&q=드론&track=...&page=1
// export=1 이면 엑셀용으로 최대 2만 건을 돌려준다.
import { NextResponse, type NextRequest } from "next/server";
import { dbConfigured } from "@/lib/server/db";
import { exportDidimdol, listDidimdol, parseQuery } from "@/lib/server/didimdol/query";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!dbConfigured()) {
    return NextResponse.json({ error: { kind: "api", message: "DB가 연결되지 않았습니다(DATABASE_URL 없음)." } }, { status: 503 });
  }
  const p = request.nextUrl.searchParams;
  const f = parseQuery(p);
  try {
    if (p.get("export") === "1") return NextResponse.json(await exportDidimdol(f));
    return NextResponse.json(await listDidimdol(f));
  } catch (e) {
    const msg = (e as Error).message;
    console.error("디딤돌 조회 실패:", msg);
    const notReady = /relation .* does not exist/.test(msg);
    return NextResponse.json(
      { error: { kind: "api", message: notReady ? "디딤돌 DB가 아직 만들어지지 않았습니다(수집 전)." : "디딤돌 선정기업을 조회하지 못했습니다." } },
      { status: 500 },
    );
  }
}
