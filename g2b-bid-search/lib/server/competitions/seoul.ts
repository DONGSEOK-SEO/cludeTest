// 서울시 공공건축 설계공모 사이트 '프로젝트 서울'(project.seoul.go.kr) 수집기.
// 서울시·자치구·SH 공모 일부는 세움터·건축HUB에 없고 여기에만 올라온다(스코어러 대조 2026-12-09: 6월 이후 3건).
// 공개 API가 없어 화면이 부르는 요청을 그대로 보낸다(모두 POST, 본문 JSON — 폼 형식은 415로 막힘).
// - 진행·심사 중 목록: /view/viewMoreListCptt.json → cpttMstListVO.cpttMstVOs
// - 결과(끝난 공모) 목록: /view/selectArcList.json {pageUnit} → 같은 자리, 공모 번호는 mappingSeq, 당선 업체는 etcInfoKr
// - 상세 조각(HTML): viewDetailCpttSummy.ajax(개요) / viewDetailCpttSch.ajax(일정) / viewDetailCpttJud2.ajax(심사위원)
// 담당자 연락처는 저장하지 않는다.
import "server-only";
import { normalizeUsage } from "./docs";

const BASE = "https://project.seoul.go.kr";
const UA = "Mozilla/5.0 (compatible; buildtalk-research)";

export const seoulDetailUrl = (seq: string) => `${BASE}/view/viewDetailCptt.do?cpttMstSeq=${seq}`;

export interface SeoulListItem {
  seq: string;
  title: string;
  org: string | null;
  location: string | null;
  step: string | null; // CPS0000 사전공고 / CPS1000 공고 / CPS2000 심사 / CPS4000 결과
  winner: string | null;
}

export interface SeoulDetail {
  method: string | null;
  usage: string | null;
  scale: number | null;
  constructCost: number | null;
  designFee: number | null;
  noticeAt: string | null;
  regEnd: string | null;
  submitEnd: string | null;
  reviewDate: string | null;
  announceDate: string | null;
  schedule: { name: string; date: string }[];
  jurors: { name: string; org: string | null; reserve: boolean }[];
}

const s = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·" };
export const decodeHtml = (v: string) =>
  v
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const text = (html: string) =>
  decodeHtml(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ")
    .trim();
/** "서울특별시 미래공간담당관 (02-2133-7635)" → 연락처를 뺀 기관명 */
const orgName = (v: string) => v.replace(/\(?\s*0\d{1,2}-\d{3,4}-\d{4}[^)]*\)?/g, "").replace(/\s+/g, " ").trim() || null;

/** 화면 일정 칸 "2026-06-15 10:00" 들 */
const datesIn = (v: string) => [...v.matchAll(/(20\d{2}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/g)].map((m) => (m[2] && m[2] !== "00:00" ? `${m[1]} ${m[2]}` : m[1]));

export function parseSummary(html: string) {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<(dt|th)[^>]*>([\s\S]*?)<\/\1>\s*<(dd|td)[^>]*>([\s\S]*?)<\/\3>/g)) {
    const k = text(m[2]).replace(/\s+/g, "");
    if (k && !(k in out)) out[k] = text(m[4]).replace(/\s+/g, " ");
  }
  // '공모 범위' 칸 안의 목록: <li><span class="sum_box">건축물 주 용도</span> 업무시설 : 공공업무시설</li> (위치·부지면적·규모도 여기)
  for (const m of html.matchAll(/<li[^>]*>\s*<span[^>]*class="sum_box"[^>]*>([\s\S]*?)<\/span>([\s\S]*?)<\/li>/g)) {
    const k = text(m[1]).replace(/\s+/g, "");
    if (k && !(k in out)) out[k] = text(m[2]).replace(/\s+/g, " ");
  }
  const million = (v?: string) => {
    const n = Number((v ?? "").replace(/,/g, "").match(/[\d.]+/)?.[0]);
    return Number.isFinite(n) && n > 0 ? Math.round(n * (/백만/.test(v ?? "") ? 1e6 : /억/.test(v ?? "") ? 1e8 : 1)) : null;
  };
  const scaleText = out["규모"] ?? "";
  // 연면적 숫자 바로 뒤에 '이상·이하·내외'가 붙으면 범위라 버림(건폐율 '10% 이하' 같은 다른 문장은 상관없음)
  const am = scaleText.match(/(?:연면적|계획면적)[^\d]{0,10}([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|m²)([^,/\n]{0,8})/);
  const area = am && !/이상|이하|미만|초과|내외/.test(am[2]) ? am : null;
  const usageRaw = out["건축물주용도"] ?? out["건축물용도"] ?? out["주용도"] ?? out["용도"] ?? "";
  return {
    method: (out["공모전유형"] ?? "").replace(/\s*공모$/, "").trim() || null,
    usage: usageRaw ? normalizeUsage(usageRaw) : null,
    scale: area ? Number(area[1].replace(/,/g, "")) : null,
    constructCost: million(out["예정공사비"]),
    designFee: million(out["예정설계비"]),
  };
}

export function parseSchedule(html: string) {
  const rows: { name: string; dates: string[] }[] = [];
  // 일정 한 줄 = <dl> 하나(<dt>단계</dt><dd class="schedule_m">일자</dd><dd class="schedule_r">비고</dd>)
  for (const dl of html.split(/<dl[\s>]/).slice(1)) {
    const name = text(dl.match(/<dt[^>]*>([\s\S]*?)<\/dt>/)?.[1] ?? "").replace(/\s+/g, " ");
    const when = dl.match(/<dd[^>]*schedule_m[^>]*>([\s\S]*?)<\/dd>/)?.[1] ?? dl.match(/<dd[^>]*>([\s\S]*?)<\/dd>/)?.[1] ?? "";
    const dates = datesIn(text(when));
    if (name && dates.length) rows.push({ name, dates });
  }
  const pick = (re: RegExp, which: "first" | "last") => {
    const r = rows.find((x) => re.test(x.name.replace(/\s+/g, "")));
    return r ? (which === "first" ? r.dates[0] : r.dates[r.dates.length - 1]) : null;
  };
  return {
    noticeAt: pick(/^시행공고|^공고$|^설계공모공고/, "first"),
    regEnd: pick(/참가등록/, "last"),
    submitEnd: pick(/작품접수|작품제출|제안서접수|접수마감/, "last"),
    reviewDate: pick(/작품심사|본심사|심사$/, "first")?.slice(0, 10) ?? null,
    announceDate: pick(/당선작발표|결과발표/, "first"),
    schedule: rows.map((r) => ({ name: r.name, date: r.dates.join(" ~ ") })),
  };
}

export function parseJurors(html: string) {
  const out: { name: string; org: string | null; reserve: boolean }[] = [];
  for (const m of html.matchAll(/<li[^>]*class="name"[^>]*>([\s\S]*?)<\/li>\s*<li[^>]*class="affiliation[^"]*"[^>]*>([\s\S]*?)<\/li>/g)) {
    const name = text(m[1]);
    const aff = text(m[2]).split(" / ")[0].trim();
    // 소속 칸에 역할만 적힌 경우("심사위원장", "예비심사위원")
    const reserve = /예비/.test(aff);
    const org = /^(?:예비)?심사위원(?:장)?$/.test(aff.replace(/\s+/g, "")) ? null : aff || null;
    if (name && !out.some((j) => j.name === name)) out.push({ name, org, reserve });
  }
  return out;
}

export class SeoulClient {
  calls = 0;

  // 상세 조각(.ajax)은 Accept 에 따라 HTML 또는 JSON을 준다. 화면과 같은 HTML을 받아 읽는다(대표 PC 시험 2026-12-09)
  private async post(path: string, body: unknown) {
    this.calls++;
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        Accept: path.endsWith(".ajax") ? "text/html, */*; q=0.01" : "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "User-Agent": UA,
        Referer: `${BASE}/view/viewListCptt.do`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`프로젝트 서울 ${path} 응답 ${res.status}`);
    return res.text();
  }

  private async listOf(path: string, body: unknown): Promise<Record<string, unknown>[]> {
    const j = JSON.parse(await this.post(path, body));
    const v = j?.cpttMstListVO?.cpttMstVOs;
    return Array.isArray(v) ? v : [];
  }

  /** 진행·심사 중 + 결과 목록(최근 arcSize건) */
  async list(arcSize = 100): Promise<SeoulListItem[]> {
    const live = await this.listOf("/view/viewMoreListCptt.json", { sortOrdr: "REG_SCH_END_DT", pageUnit: 200 });
    const arc = await this.listOf("/view/selectArcList.json", { pageUnit: arcSize });
    const items = new Map<string, SeoulListItem>();
    const add = (r: Record<string, unknown>, seq: string, winner: string | null) => {
      const title = decodeHtml(s(r.titleKr));
      if (!seq || !title) return;
      items.set(seq, {
        seq,
        title,
        org: orgName(s(r.prmtrKr)),
        location: s(r.trgetAdresKr) || null,
        step: s(r.stepTypeCd) || null,
        winner: winner ?? items.get(seq)?.winner ?? null,
      });
    };
    for (const r of live) add(r, s(r.cpttMstSeq), null);
    for (const r of arc) add(r, s(r.mappingSeq) || s(r.cpttMstSeq), s(r.etcInfoKr) || null);
    return [...items.values()];
  }

  async detail(seq: string): Promise<SeoulDetail> {
    const body = { cpttMstSeq: Number(seq) };
    const [sum, sch, jud] = await Promise.all([
      this.post("/view/viewDetailCpttSummy.ajax", body),
      this.post("/view/viewDetailCpttSch.ajax", body),
      this.post("/view/viewDetailCpttJud2.ajax", body),
    ]);
    return { ...parseSummary(sum), ...parseSchedule(sch), jurors: parseJurors(jud) };
  }
}
