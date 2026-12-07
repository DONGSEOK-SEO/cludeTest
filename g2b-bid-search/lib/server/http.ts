import "server-only";
import { NextResponse } from "next/server";
import { dateCount, isYmd } from "../dates";
import { hasCondition, readSearch, type Search } from "../search";
import type { ApiErrorBody } from "../types";
import { G2BError } from "./g2b";
import { findIndustry } from "./industries";

export function fail(e: unknown) {
  if (e instanceof G2BError) {
    return NextResponse.json<ApiErrorBody>({ error: { kind: e.kind, message: e.message } }, { status: e.status });
  }
  console.error(e);
  return NextResponse.json<ApiErrorBody>(
    { error: { kind: "api", message: "서버에서 처리하지 못했습니다. 잠시 후 다시 시도해 주세요." } },
    { status: 500 },
  );
}

/** 검색 조건: 업종코드는 업종 목록에 있는 것만(자유 입력값으로 조회하지 않음), 업종·공고명·기관·공고번호 중 하나는 있어야 한다 */
export async function requireSearch(p: URLSearchParams): Promise<Search> {
  const raw = (p.get("code") ?? "").trim();
  if (raw && !/^\d{4}$/.test(raw)) throw new G2BError("input", "업종을 목록에서 선택해 주세요.", 400);
  const s = readSearch(p);
  if ((p.get("no") ?? "").trim() && !s.no) throw new G2BError("input", "공고번호 형식이 잘못됐습니다(예: R26BK01880689).", 400);
  if (s.code && !(await findIndustry(s.code))) throw new G2BError("input", `업종 목록에 없는 코드입니다: ${s.code}`, 400);
  if (!hasCondition(s)) throw new G2BError("input", "업종, 공고명, 기관명, 공고번호 중 하나는 입력해 주세요.", 400);
  return s;
}

/** 조회 구간은 날짜 경계로 자른 최대 7일 */
export function requireWindow(from: string | null, to: string | null) {
  if (!isYmd(from) || !isYmd(to) || from > to) throw new G2BError("input", "조회 기간이 잘못됐습니다.", 400);
  if (dateCount(from, to) > 7) throw new G2BError("range", "한 번에 조회할 수 있는 기간은 7일입니다.", 400);
  return { from, to };
}

export function requireNotice(no: string | null, ord: string | null) {
  if (!no || !/^[A-Z0-9]{6,20}$/.test(no) || !ord || !/^\d{1,3}$/.test(ord)) {
    throw new G2BError("input", "공고번호가 잘못됐습니다.", 400);
  }
  return { no, ord };
}
