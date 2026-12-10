// 스코어러 플러스(plus.scorer.co.kr) 수집기.
// 발주처가 스코어러에 공모 운영을 맡기면 공식 공고·접수가 여기에만 올라온다(예: 태백 황지정보산업고, 2026-12-10 확인).
// 세움터·건축HUB·나라장터·교육청 게시판 어디에도 없는 공모가 생겨, 대표 결정(2026-12-10 '상세까지 수집')으로 넣는다.
// - 목록: 첫 화면(/) 공모 카드 <a href="/{주소}"><div class="cmpt-card"><div class="title">…  (진행 중 + 종료 전부)
// - 상세: /{주소} 서버 렌더링 HTML. <table><caption>개요</caption>…, <caption>일정</caption>…, JURY 칸의 cmpt-item-title/subtitle
// 담당자 연락처·첨부파일·질의응답은 저장하지 않는다.
import "server-only";
import { normalizeUsage } from "./docs";
import { decodeHtml } from "./seoul";

const BASE = "https://plus.scorer.co.kr";
const UA = "Mozilla/5.0 (compatible; buildtalk-research)";

export const plusUrl = (slug: string) => `${BASE}/${slug}`;

export interface PlusListItem {
  slug: string;
  title: string;
  ended: boolean;
}

export interface PlusDetail {
  title: string | null;
  org: string | null;
  location: string | null;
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

const text = (html: string) =>
  decodeHtml(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

/** 주소 같은 첫 화면 메뉴(서비스 소개 등)는 공모가 아니다 */
const NOT_SLUG = new Set(["about", "en", "login", "join", "mypage"]);

export function parseList(html: string): PlusListItem[] {
  const out = new Map<string, PlusListItem>();
  for (const m of html.matchAll(/<a[^>]*href="(?:https?:\/\/plus\.scorer\.co\.kr)?\/([A-Za-z0-9_-]+)\/?"[^>]*>([\s\S]*?)<\/a>/g)) {
    const [, slug, inner] = m;
    if (NOT_SLUG.has(slug) || !/cmpt-card/.test(inner)) continue;
    const title = text(inner.match(/<div[^>]*class="title"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "");
    if (title && !out.has(slug)) out.set(slug, { slug, title, ended: /end-cmpt|공모\s*종료/.test(inner) });
  }
  return [...out.values()];
}

/** "2026. 12. 04. (금) 10:00 ~ 2026. 12. 10. (목) 16:00", "2027. 01. 08. (금) 10:00~15:00" → 날짜(+시각) 목록 */
export function datesIn(v: string): string[] {
  const out: string[] = [];
  const re = /(20\d{2})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?(?:\s*\([^)]*\))?(?:\s*(\d{1,2}):(\d{2}))?(?:\s*~\s*(\d{1,2}):(\d{2})(?!\s*\d))?/g;
  for (const m of v.matchAll(re)) {
    const d = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    const t = (h?: string, mi?: string) => (h && mi ? ` ${h.padStart(2, "0")}:${mi}` : "");
    out.push(d + t(m[4], m[5]));
    // 같은 날 시각만 이어 적은 경우("10:00~15:00")는 끝 시각을 한 번 더 넣는다
    if (m[6]) out.push(d + t(m[6], m[7]));
  }
  return out;
}

function table(html: string, caption: string): [string, string][] {
  const t = html.match(new RegExp(`<caption>\\s*${caption}\\s*</caption>([\\s\\S]*?)</table>`))?.[1] ?? "";
  return [...t.matchAll(/<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => [text(m[1]), text(m[2])]);
}

/** "약 7.9억 원 (787,014,000원)" → 787014000 */
const won = (v?: string) => {
  if (!v) return null;
  const exact = v.match(/([\d,]{5,})\s*원/);
  if (exact) return Number(exact[1].replace(/,/g, "")) || null;
  const eok = v.match(/([\d.]+)\s*억/);
  if (eok) return Math.round(Number(eok[1]) * 1e8) || null;
  const man = v.match(/([\d,.]+)\s*(백만|천만|만)\s*원/);
  if (man) return Math.round(Number(man[1].replace(/,/g, "")) * ({ 백만: 1e6, 천만: 1e7, 만: 1e4 } as Record<string, number>)[man[2]]) || null;
  return null;
};

/** 공모명에서 공모 방식(스코어러·세움터와 같은 이름) */
export const methodFromTitle = (t: string) => {
  const c = t.replace(/\s+/g, "");
  if (/국제/.test(c)) return "국제";
  if (/지명/.test(c)) return "지명";
  if (/제안/.test(c)) return "제안";
  if (/간이/.test(c)) return "간이";
  if (/제한/.test(c)) return "제한";
  if (/일반/.test(c)) return "일반";
  return null;
};

export function parseDetail(html: string): PlusDetail {
  const title = text(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").replace(/\s*-\s*스코어러 플러스\s*$/, "") || null;
  const info = new Map(table(html, "개요").map(([k, v]) => [k.replace(/\s+/g, ""), v]));
  const rows = table(html, "일정").map(([name, when]) => ({ name, dates: datesIn(when) })).filter((r) => r.name && r.dates.length);
  const pick = (re: RegExp, which: "first" | "last", from: "first" | "last" = "first") => {
    const hits = rows.filter((x) => re.test(x.name.replace(/\s+/g, "")));
    const r = from === "first" ? hits[0] : hits[hits.length - 1];
    return r ? (which === "first" ? r.dates[0] : r.dates[r.dates.length - 1]) : null;
  };
  const scaleText = info.get("연면적") ?? info.get("규모") ?? "";
  const area = /이상|이하|미만|초과|내외/.test(scaleText) ? null : scaleText.match(/([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|m²)/);
  const usageRaw = info.get("용도") ?? info.get("건축물용도") ?? "";

  // 심사위원: JURY 칸(다음 칸 WINNERS 전까지)의 이름·소속
  const j = html.indexOf("JURY");
  const jEnd = html.indexOf("WINNERS", j);
  const jury = j >= 0 ? html.slice(j, jEnd > j ? jEnd : j + 30000) : "";
  const jurors: PlusDetail["jurors"] = [];
  for (const m of jury.matchAll(/class="cmpt-item-title"[^>]*>([\s\S]*?)<\/div>(?:\s*<div[^>]*class="cmpt-item-subtitle"[^>]*>([\s\S]*?)<\/div>)?/g)) {
    const name = text(m[1]);
    const aff = text(m[2] ?? "");
    const reserve = /예비/.test(name + aff);
    const org = /^(?:예비)?심사위원(?:장)?$/.test(aff.replace(/\s+/g, "")) ? null : aff || null;
    if (name && name.length <= 20 && !jurors.some((x) => x.name === name)) jurors.push({ name: name.replace(/\s*\(예비\)\s*/, ""), org, reserve });
  }

  return {
    title,
    org: info.get("발주기관") || info.get("발주처") || null,
    location: info.get("대지위치") || info.get("대상지") || info.get("위치") || null,
    method: methodFromTitle(title ?? ""),
    usage: usageRaw ? normalizeUsage(usageRaw) : null,
    scale: area ? Number(area[1].replace(/,/g, "")) : null,
    constructCost: won(info.get("공사비") ?? info.get("예정공사비")),
    designFee: won(info.get("설계비") ?? info.get("예정설계비")),
    noticeAt: pick(/^공고|^재공고/, "first"),
    regEnd: pick(/참가등록/, "last"),
    submitEnd: pick(/작품접수|작품제출|제안서접수|제출/, "last"),
    // 1차·2차 심사가 있으면 마지막(본) 심사
    reviewDate: pick(/심사/, "first", "last")?.slice(0, 10) ?? null,
    announceDate: pick(/당선작발표|결과발표/, "first") ?? pick(/발표/, "first", "last"),
    schedule: rows.map((r) => ({ name: r.name, date: r.dates.join(" ~ ") })),
    jurors,
  };
}

export class PlusClient {
  calls = 0;

  private async get(path: string) {
    this.calls++;
    const res = await fetch(`${BASE}${path}`, {
      headers: { Accept: "text/html", "User-Agent": UA },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`스코어러 플러스 ${path} 응답 ${res.status}`);
    return res.text();
  }

  async list() {
    return parseList(await this.get("/"));
  }

  async detail(slug: string) {
    return parseDetail(await this.get(`/${slug}`));
  }
}
