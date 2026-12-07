// 입찰·낙찰 조회 검색 조건 (화면과 서버가 같이 쓴다)
// 나라장터 API(…ServcPPSSrch)가 업종코드·공고명·공고기관·수요기관·추정가격 범위·공고번호로 검색해 준다.

export interface Search {
  /** 업종코드 4자리 (없으면 업종 제한 없이 검색) */
  code: string;
  /** 공고명 일부 */
  name: string;
  /** 입찰공고번호 (있으면 다른 조건 대신 이 공고만 찾음) */
  no: string;
  /** 공고기관명 일부 */
  ntce: string;
  /** 수요기관명 일부 */
  dmnd: string;
  /** 추정가격 하한·상한(원, 숫자만) */
  pmin: string;
  pmax: string;
}

export const EMPTY_SEARCH: Search = { code: "", name: "", no: "", ntce: "", dmnd: "", pmin: "", pmax: "" };
const KEYS = Object.keys(EMPTY_SEARCH) as (keyof Search)[];

/** 주소 값을 검색 조건으로 바꾼다(형식에 안 맞는 값은 버림) */
export function readSearch(p: URLSearchParams): Search {
  const t = (k: string, max = 100) => (p.get(k) ?? "").trim().replace(/\s+/g, " ").slice(0, max);
  const digits = (k: string) => {
    const v = t(k, 20).replace(/[^\d]/g, "");
    return v && Number(v) > 0 ? String(Number(v)) : "";
  };
  const code = t("code", 4);
  const no = t("no", 30).toUpperCase().replace(/-\d{1,3}$/, ""); // "R26BK01880689-000" 처럼 차수가 붙어 와도 받는다
  return {
    code: /^\d{4}$/.test(code) ? code : "",
    name: t("name"),
    no: /^[A-Z0-9]{6,20}$/.test(no) ? no : "",
    ntce: t("ntce"),
    dmnd: t("dmnd"),
    pmin: digits("pmin"),
    pmax: digits("pmax"),
  };
}

/** 업종·공고명·기관·공고번호 중 하나는 있어야 조회한다(전국 용역 공고 전체를 받으면 호출 수가 너무 많음) */
export function hasCondition(s: Search) {
  return Boolean(s.code || s.name || s.no || s.ntce || s.dmnd);
}

export function searchParams(s: Search): URLSearchParams {
  const p = new URLSearchParams();
  for (const k of KEYS) if (s[k]) p.set(k, s[k]);
  return p;
}

export const sameSearch = (a: Search, b: Search) => KEYS.every((k) => a[k] === b[k]);

/** 엑셀 메모·파일 이름용 설명 */
export function searchLabel(s: Search, industryName?: string) {
  const parts: string[] = [];
  if (s.no) parts.push(`공고번호 ${s.no}`);
  if (s.code) parts.push(`업종 ${s.code}${industryName ? ` ${industryName}` : ""}`);
  if (s.name) parts.push(`공고명 "${s.name}"`);
  if (s.ntce) parts.push(`공고기관 "${s.ntce}"`);
  if (s.dmnd) parts.push(`수요기관 "${s.dmnd}"`);
  if (s.pmin || s.pmax)
    parts.push(`추정가격 ${s.pmin ? `${Number(s.pmin).toLocaleString()}원` : ""}~${s.pmax ? `${Number(s.pmax).toLocaleString()}원` : ""}`);
  return parts.join(" · ");
}

export function searchFileTag(s: Search) {
  return s.no || s.code || "search";
}
