// NTIS(국가과학기술지식정보서비스) "국가R&D 과제검색 서비스(전체용)" 호출
// 매뉴얼: 01.통합OpenAPI_국가R&D 과제검색(전체용)_매뉴얼_2025.pdf
// 대외(웹) 용도로는 매뉴얼이 정한 14개 항목만 쓸 수 있다 — 사업자등록번호 등은 받지도 화면에 내지도 않는다.
import "server-only";
import { XMLParser } from "fast-xml-parser";

const ENDPOINT = "https://www.ntis.go.kr/rndopen/openApi/public_project";
/** 내역사업명(PB05)에 이 말이 들어간 과제만 받는다 */
const TRACK_QUERY = "디딤돌";

export class NtisError extends Error {}

function authKey() {
  const k = process.env.NTIS_AUTH_KEY;
  if (!k) throw new NtisError("NTIS_AUTH_KEY가 설정되지 않았습니다.");
  return k;
}

const parser = new XMLParser();

/** 검색어와 일치한 부분을 감싸는 <span class="search_word">…</span> 표시를 없앤다 */
function stripHighlight(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).replace(/<span class="search_word">/g, "").replace(/<\/span>/g, "").trim();
  return s || null;
}

function num(v: unknown): number | null {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function ymd(v: unknown): string | null {
  const s = stripHighlight(v);
  if (!s || !/^\d{8}$/.test(s)) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

export interface NtisProject {
  projectNumber: string;
  title: string;
  company: string | null;
  manager: string | null;
  budgetProject: string | null;
  bigprojectTitle: string | null;
  ministry: string | null;
  manageAgency: string | null;
  projectYear: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  governmentFunds: number | null;
  totalFunds: number | null;
  teaser: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toProject(hit: any): NtisProject | null {
  const projectNumber = stripHighlight(hit?.ProjectNumber);
  const title = stripHighlight(hit?.ProjectTitle?.Korean);
  if (!projectNumber || !title) return null;
  const bigprojectTitle = stripHighlight(hit?.BigprojectTitle);
  return {
    projectNumber,
    title,
    company: stripHighlight(hit?.ResearchAgency?.Name),
    manager: stripHighlight(hit?.Manager?.Name),
    budgetProject: stripHighlight(hit?.BudgetProject?.Name),
    bigprojectTitle,
    ministry: stripHighlight(hit?.Ministry?.Name),
    manageAgency: stripHighlight(hit?.ManageAgency?.Name),
    projectYear: num(hit?.ProjectYear),
    periodStart: ymd(hit?.ProjectPeriod?.Start),
    periodEnd: ymd(hit?.ProjectPeriod?.End),
    governmentFunds: num(hit?.GovernmentFunds),
    totalFunds: num(hit?.TotalFunds),
    teaser: teaserText(hit?.Goal?.Teaser),
  };
}

/** 일부 과제는 요약 대신 "AB01" 같은 내부 필드 코드가 그대로 들어온다 — 그런 값은 버린다 */
function teaserText(v: unknown): string | null {
  const s = stripHighlight(v);
  if (!s || /^[A-Z]{2}\d{2}$/.test(s)) return null;
  return s;
}

/** 내역사업명에 "디딤돌"이 들어간 국가R&D 과제를 한 구간(startPosition 기준) 가져온다 */
export async function fetchProjects(startPosition: number, displayCount = 300): Promise<{ total: number; items: NtisProject[] }> {
  return requestProjects({ searchField: "", addQuery: `PB05=${TRACK_QUERY}` }, startPosition, displayCount);
}

/** 검색어(query)로 국가R&D 과제 전체(모든 사업)를 한 구간 가져온다. 사례 조사용(scripts/research-export.ts) */
export async function searchProjects(query: string, startPosition: number, displayCount = 300): Promise<{ total: number; items: NtisProject[] }> {
  return requestProjects({ query, searchField: "" }, startPosition, displayCount);
}

async function requestProjects(
  extra: Record<string, string>,
  startPosition: number,
  displayCount: number,
): Promise<{ total: number; items: NtisProject[] }> {
  const p = new URLSearchParams({
    collection: "project",
    ...extra,
    displayCount: String(displayCount),
    startPosition: String(startPosition),
    apprvKey: authKey(),
    cmbnApiYn: "Y",
  });
  const res = await fetch(`${ENDPOINT}?${p.toString()}`, { cache: "no-store" });
  const text = await res.text();
  if (!res.ok) throw new NtisError(`NTIS 응답 오류(HTTP ${res.status})`);
  if (text.includes("<error>")) throw new NtisError(text.replace(/<[^>]+>/g, "").trim() || "NTIS 인증 오류");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const doc: any = parser.parse(text);
  const result = doc?.RESULT;
  if (!result) throw new NtisError("NTIS 응답을 해석하지 못했습니다.");
  const total = Number(result.TOTALHITS ?? 0);
  const hitsRaw = result.RESULTSET?.HIT;
  const hits: unknown[] = hitsRaw == null ? [] : Array.isArray(hitsRaw) ? hitsRaw : [hitsRaw];
  const items = hits.map(toProject).filter((x): x is NtisProject => x != null);
  return { total, items };
}
