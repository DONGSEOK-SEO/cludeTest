// 입찰공고 한 구간(최대 7일): /api/bids?code=4817&name=관제탑&dmnd=&ntce=&pmin=&pmax=&from=20261118&to=20261124
// no=공고번호 가 있으면 기간과 상관없이 그 공고의 모든 차수를 돌려준다.
import { NextResponse, type NextRequest } from "next/server";
import { getBidWindow } from "@/lib/server/bids";
import { fail, requireSearch, requireWindow } from "@/lib/server/http";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    const p = request.nextUrl.searchParams;
    const search = await requireSearch(p);
    const { from, to } = requireWindow(p.get("from"), p.get("to"));
    return NextResponse.json(await getBidWindow(search, from, to));
  } catch (e) {
    return fail(e);
  }
}
