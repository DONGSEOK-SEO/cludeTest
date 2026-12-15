// 대한건축사협회 '건축사검색'(https://www.kira.or.kr/memfind/main.do)으로 건축사사무소의 대표 건축사·주소·전화를 찾는다.
// - GET main.do?selectCheck=sc_mf_officeNameL(사무소명)|sc_mf_knameL(건축사명)&textValue=검색어&page=N, 로그인·쿠키 없이 열린다
// - 응답은 HTML 표 한 쪽에 10줄: 성명 / 사무실명 / 주소 / 전화번호 / 팩스
// - 협회 정회원 사무소만 나온다. 같은 이름 사무소가 여럿이면(예: '이상도시' 6곳) 대표설계자 이름·공모 지역으로 고른다
import "server-only";
import { regionOf } from "../../region";

const BASE = "https://www.kira.or.kr/memfind/main.do";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export interface KiraRow {
  ceo: string;
  office: string;
  address: string;
  tel: string;
  fax: string;
}

const CORP = /\(주\)|㈜|주식회사|\(유\)|유한회사|\(합\)|합자회사|\(사\)|\(재\)/g;
/** 이름 맞추기용 값: 회사 형태 표시·띄어쓰기·기호를 뺀다. SQL 쪽 NAME_KEY_SQL과 같은 규칙 */
export const nameKey = (s: string) => s.replace(CORP, "").replace(/[^0-9A-Za-z가-힣]/g, "").toLowerCase();
const OFFICE_WORDS = /종합건축사사무소|건축사사무소|건축사무소|건축설계사무소|건축사사무(?!소)/g;
/** '건축사사무소' 같은 흔한 낱말까지 뺀 값(표기 순서가 다른 같은 사무소를 맞출 때) */
export const coreKey = (s: string) => nameKey(s).replace(OFFICE_WORDS, "");

/**
 * 협회 검색어(협회는 이름 일부 일치로 찾는다): 회사 형태·'건축사사무소'를 빼고 남은 낱말 중 가장 긴 것.
 * 남는 낱말이 한 글자뿐이면('종합건축사사무소 창', '원건축사사무소') 회사 형태만 뺀 이름을, '건축사사무소' 앞뒤를 띄운 꼴과 붙인 꼴로
 */
export function searchTerms(name: string): string[] {
  const words = name
    .replace(CORP, " ")
    .replace(OFFICE_WORDS, " ")
    .replace(/[^0-9A-Za-z가-힣\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const clean0 = name.replace(CORP, " ").replace(/\([^)]*\)/g, " ").replace(/[^0-9A-Za-z가-힣\s]/g, " ").replace(/\s+/g, " ").trim();
  if (words.length) {
    // 긴 낱말부터 두 개 + 사무소 이름 전체(짧은 낱말은 협회 결과가 너무 많아 원하는 곳이 5쪽 밖으로 밀릴 수 있다)
    const byLen = [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 2);
    return [...new Set([byLen[0], clean0, ...byLen.slice(1)])].filter((t) => t.length >= 2);
  }
  const clean = name.replace(CORP, " ").replace(/[^0-9A-Za-z가-힣\s]/g, " ").replace(/\s+/g, " ").trim();
  const spaced = clean.replace(OFFICE_WORDS, (m) => ` ${m} `).replace(/\s+/g, " ").trim();
  return [...new Set([spaced, clean])].filter((t) => t.length >= 2);
}

const text = (h: string) =>
  h
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

export function parseKira(html: string): KiraRow[] {
  const at = html.indexOf("사무실명");
  if (at < 0) throw new Error("협회 검색 화면 구조가 바뀌었습니다(사무실명 칸 없음).");
  const body = html.slice(at).match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] ?? "";
  const rows: KiraRow[] = [];
  for (const tr of body.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const td = (tr.match(/<td[\s\S]*?<\/td>/gi) ?? []).map(text);
    if (td.length < 3 || !td[1]) continue;
    rows.push({ ceo: td[0], office: td[1], address: td[2], tel: td[3] ?? "", fax: td[4] ?? "" });
  }
  return rows;
}

/** 사무소명으로 찾는다(최대 maxPages쪽 = 10×쪽 수) */
export async function searchOffices(term: string, maxPages = 5, timeoutMs = 8000): Promise<KiraRow[]> {
  const all: KiraRow[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = `${BASE}?selectCheck=sc_mf_officeNameL&textValue=${encodeURIComponent(term)}&page=${page}`;
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    if (!res.ok) throw new Error(`협회 검색 응답 ${res.status}`);
    const rows = parseKira(await res.text());
    all.push(...rows);
    if (rows.length < 10) break;
  }
  return all;
}

export interface OfficeMatch {
  status: "ok" | "none" | "ambiguous";
  row: KiraRow | null;
  candidates: KiraRow[];
}

/**
 * 공모 결과의 사무소 이름에 맞는 협회 등록 사무소를 고른다.
 * 1) 이름이 같은(회사 형태·띄어쓰기 무시) 사무소 → 없으면 '건축사사무소' 낱말까지 무시하고 같은 사무소
 * 2) 여럿이면 대표설계자 이름이 협회 성명과 같은 곳 → 그래도 여럿이면 입상 공모가 가장 많은 시·도에 있는 곳
 */
export function pickOffice(key: string, rows: KiraRow[], designers: string[], sidos: string[]): OfficeMatch {
  let cand = rows.filter((r) => nameKey(r.office) === key);
  if (!cand.length) {
    const core = key.replace(OFFICE_WORDS, "");
    if (core.length >= 2) cand = rows.filter((r) => coreKey(r.office) === core);
  }
  const uniq = [...new Map(cand.map((r) => [`${r.ceo}|${r.address}`, r])).values()];
  // 주소 표기(층·호·괄호)만 다르거나 전화가 같으면 같은 사무소로 본다
  const groups = groupOffices(uniq);
  if (groups.length === 1 && uniq.length > 1) return { status: "ok", row: { ...uniq[0], ceo: uniq.map((r) => r.ceo).join(", ") }, candidates: [] };
  if (!uniq.length) return { status: "none", row: null, candidates: [] };
  if (uniq.length === 1) return { status: "ok", row: uniq[0], candidates: [] };
  // 한 사무소에 건축사가 여럿 등록된 경우(주소가 모두 같음): 한 곳으로 보고 이름을 이어 둔다
  if (new Set(uniq.map((r) => r.address.replace(/\s/g, ""))).size === 1) return { status: "ok", row: { ...uniq[0], ceo: uniq.map((r) => r.ceo).join(", ") }, candidates: [] };
  const ds = new Set(designers.map((d) => d.replace(/\s/g, "")).filter(Boolean));
  const byName = uniq.filter((r) => ds.has(r.ceo.replace(/\s/g, "")));
  if (byName.length === 1) return { status: "ok", row: byName[0], candidates: [] };
  const pool = byName.length ? byName : uniq;
  const one = (rs: KiraRow[]) => (rs.length > 1 && groupOffices(rs).length === 1 ? { ...rs[0], ceo: rs.map((r) => r.ceo).join(", ") } : null);
  for (const sido of sidos) {
    const want = regionOf(sido);
    const inSido = pool.filter((r) => regionOf(r.address.split(" ")[0] ?? "") === want);
    if (inSido.length === 1) return { status: "ok", row: inSido[0], candidates: [] };
    const same = one(inSido);
    if (same) return { status: "ok", row: same, candidates: [] };
    if (inSido.length > 1) break; // 가장 많은 지역에 여럿이면 더 고르지 않는다
  }
  return { status: "ambiguous", row: null, candidates: pool.slice(0, 10) };
}

/** 주소에서 도로명·건물번호까지만 남긴 값(층·호·괄호 동 이름·건물 이름은 뺀다) */
export function addrKey(a: string): string {
  const t = a.replace(/\([^)]*\)/g, " ").replace(/,/g, " ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const w of t) {
    out.push(w);
    if (out.length >= 3 && /^\d+(-\d+)?$/.test(w)) break; // '중앙로134번길 12' 처럼 건물번호에서 끝
  }
  return out.join("").replace(/특별자치도|특별자치시|특별시|광역시/g, "");
}

const telKey = (t: string) => {
  const d = t.replace(/\D/g, "");
  return d.length >= 8 ? d : "";
};

/** 같은 사무소끼리 묶는다(주소 키나 전화가 같으면 한 곳) */
export function groupOffices(rows: KiraRow[]): KiraRow[][] {
  const parent = rows.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    for (const k of [`a:${addrKey(r.address)}`, telKey(r.tel) ? `t:${telKey(r.tel)}` : ""]) {
      if (!k || k === "a:") continue;
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else parent[find(i)] = find(j);
    }
  });
  const g = new Map<number, KiraRow[]>();
  rows.forEach((r, i) => g.set(find(i), [...(g.get(find(i)) ?? []), r]));
  return [...g.values()];
}
