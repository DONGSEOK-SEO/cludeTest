// 세움터(건축행정시스템, www.eais.go.kr) '공공건축 설계공모' 수집기.
// 공공기관이 설계공모를 올리는 국가 등록처라 건축HUB보다 많다(2026-12-08 기준 5,857건, 2019년부터).
// 공개 API가 없어 화면이 부르는 목록 요청(POST /awp/AWPAIA01R02, JSON)을 그대로 보낸다.
// - 화면이 붙이는 머리글 UntClsfCd: 1000 이 없으면 400으로 막힌다
// - currentPage=0, countPerPage=N 이면 처음 N건을 한 번에 준다(진행상태 4가지를 한 번씩, 하루 4회 호출)
// - 목록에 공고 정보·일정·심사위원 이름·당선 업체가 들어 있다. 2등 이하 입상작과 심사위원 소속은 목록에 없어
//   공고 상세 화면이 부르는 요청(R04 심사위원, R05 참가·입상작)을 공고마다 따로 부른다(detail, 2026-12-14)
// 담당자 이름·아이디는 받지 않는다.
import "server-only";

const BASE = "https://www.eais.go.kr";
const PAGE = `${BASE}/moct/awp/aia01/AWPAIA01L01`;
const LIST = `${BASE}/awp/AWPAIA01R02`;
const UA = "Mozilla/5.0 (compatible; buildtalk-research)";

/** 목록의 진행상태 탭 */
export const EAIS_TABS = [
  { stat: "progRegist", status: "ongoing" as const }, // 참가등록중
  { stat: "progReceipt", status: "ongoing" as const }, // 작품접수중
  { stat: "finJudgeUnregist", status: "done" as const }, // 완료(심사결과 미등록)
  { stat: "finJudgeRegist", status: "done" as const }, // 완료(심사결과 등록)
];
export type EaisStat = (typeof EAIS_TABS)[number]["stat"];

// 세움터 코드표(AWPAIA01R01?code=PB001/PB003/PB012, 2026-12-08 확인)
const METHOD: Record<string, string> = {
  "1": "일반",
  "2": "2단계",
  "3": "제안",
  "4": "제한",
  "5": "지명",
  "6": "기타",
  "7": "간이",
};
const ORG_TYPE: Record<string, string> = {
  "1": "국가기관(중앙부처)",
  "2": "광역지자체",
  "8": "기초지자체",
  "3": "교육청",
  "6": "공공기관",
  "7": "지방공기업",
  "99": "기타",
};
export const USAGE: Record<string, string> = {
  "1": "단독주택",
  "2": "공동주택",
  "3": "제1종 근린생활시설",
  "4": "제2종 근린생활시설",
  "5": "문화 및 집회시설",
  "6": "종교시설",
  "7": "판매시설",
  "8": "운수시설",
  "9": "의료시설",
  "10": "교육연구시설",
  "11": "노유자시설",
  "12": "수련시설",
  "13": "운동시설",
  "14": "업무시설",
  "15": "숙박시설",
  "16": "위락시설",
  "17": "관광 휴게시설",
  "18": "장례시설",
  "19": "공장",
  "20": "창고시설",
  "21": "위험물저장및처리시설",
  "22": "자동차관련시설",
  "23": "동·식물관련시설",
  "24": "교정및군사시설",
  "25": "방송통신시설",
  "26": "발전시설",
  "27": "묘지관련시설",
  "28": "자원순환관련시설",
  "29": "야영장시설",
};

export interface EaisItem {
  seq: string; // 공고 일련번호(pssrpPblancSeqno)
  stat: EaisStat;
  status: "ongoing" | "done";
  title: string;
  method: string | null;
  usage: string | null;
  scale: number | null;
  org: string | null;
  orgType: string | null;
  dept: string | null;
  location: string | null;
  sido: string | null;
  totalCost: number | null; // 총사업비(pssrpPrrngAmt)
  designFee: number | null;
  noticeAt: string | null; // YYYY-MM-DD HH:MI
  regEnd: string | null;
  submitEnd: string | null;
  /** 참가등록 시작·방식, 작품 접수 방식, 참가자격('공고문 참조' 같은 값은 뺌) */
  extra: { regStart?: string; regWay?: string; submitWay?: string; qualify?: string };
  reviewDate: string | null; // YYYY-MM-DD
  announceDate: string | null;
  intl: boolean;
  repbp: boolean;
  linkUrl: string | null; // 기관 공고 원문
  jurors: string[]; // 심사위원 이름(세움터는 소속·고유번호를 주지 않는다 → 첨부 공고서·지침서 pdf에서 소속을 읽는다)
  files: string[]; // 첨부 파일 번호(1: 공고서, 2: 지침서). 받는 주소는 eaisFileUrl()
  winner: { company: string; award: string | null } | null;
}

const s = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const num = (v: unknown) => {
  const t = s(v).replace(/[^\d.]/g, "");
  const n = Number(t);
  return t && Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * 세움터 금액은 발주처가 원·천원·백만원 단위를 섞어 적는다(예: 설계비 10.2억 원이 1022, 17.3억 원이 1730539).
 * 설계공모 대상은 설계비가 수천만 원 이상이므로, 그보다 작으면 천원 → 만원 → 백만원 순으로 처음 그 금액을 넘는 단위로 본다.
 */
export function fixWon(v: number | null, min: number): number | null {
  if (v == null) return null;
  for (const m of [1, 1e3, 1e4, 1e6]) if (v * m >= min) return v * m;
  return v;
}

const REFER = /^(?:공고|공모|설계공모)?\s*(?:서|문|지침서|요강)?\s*(?:참조|참고|따름)|^-$/;
function eaisExtra(r: Record<string, unknown>): EaisItem["extra"] {
  const out: EaisItem["extra"] = {};
  const put = (k: keyof EaisItem["extra"], v: string | null) => {
    const t = (v ?? "").trim();
    if (t && t !== "null" && t.length <= 80 && !REFER.test(t)) out[k] = t;
  };
  put("regStart", eaisDate(r.regStrtDt));
  put("regWay", s(r.regMthNm));
  put("submitWay", s(r.pssrpSubmtMthNm));
  put("qualify", s(r.appQlfyNm));
  return out;
}

/** 20261208170000 / 2026.12.08 / 20261208 → "2026-12-08 17:00" 또는 "2026-12-08" */
export function eaisDate(v: unknown, withTime = true): string | null {
  const d = s(v).replace(/\D/g, "");
  if (d.length < 8) return null;
  const day = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  if (!withTime || d.length < 12) return day;
  const hm = `${d.slice(8, 10)}:${d.slice(10, 12)}`;
  return hm === "00:00" ? day : `${day} ${hm}`;
}

export function toEaisItem(r: Record<string, unknown>, stat: EaisStat): EaisItem | null {
  const seq = s(r.pssrpPblancSeqno);
  // 세움터 공고명에 HTML 기호가 그대로 들어 있는 경우("건축&middot;통신")
  const title = s(r.pssrpPblancNm)
    .replace(/&middot;/g, "·")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  if (!seq || !title) return null;
  const tab = EAIS_TABS.find((t) => t.stat === stat)!;
  const lot = [s(r.pssrpMnnm), s(r.pssrpSlno)].filter((x) => x && x !== "0").join("-");
  const location =
    [s(r.naSidoNm), s(r.naSigunguNm), s(r.naBjdongNm), lot, s(r.pssrpDetlAddr)].filter((x) => x && x !== "null").join(" ") || null;
  const link = s(r.pssrpLinkPath);
  const company = s(r.winPssrpPartinOfficeNm);
  return {
    seq,
    stat,
    status: tab.status,
    title,
    method: METHOD[s(r.pssrpPblancMthdCd)] ?? null,
    usage: USAGE[s(r.pssrpPrposGuyukCd)] ?? null,
    scale: num(r.pssrpScaleNm),
    org: s(r.pssrpKikNm) || null,
    orgType: ORG_TYPE[s(r.pssrpKikTypeCd)] ?? null,
    dept: s(r.pssrpChargeDeptNm) || null,
    location,
    sido: s(r.naSidoNm) || null,
    totalCost: fixWon(num(r.pssrpPrrngAmt), 1e8), // 총사업비 1억 원 미만은 단위 오기로 본다
    designFee: fixWon(num(r.pssrpDsgnAmt), 2e7), // 설계비 2천만 원 미만은 단위 오기로 본다
    noticeAt: eaisDate(r.pssrpPblancDt),
    regEnd: eaisDate(r.regClosDt),
    extra: eaisExtra(r),
    submitEnd: eaisDate(r.pssrpSubmtClosDate) ?? eaisDate(r.pssrpSubmtClosDay),
    reviewDate: eaisDate(r.pssrpJdgmnStrtDate, false),
    announceDate: eaisDate(r.winPrdctPresnatnDate) ?? eaisDate(r.winPrdctPresnatnDt), // 실제 값은 …Date 에 옴
    intl: s(r.intrlPssrpYn) === "1",
    repbp: s(r.repblancYnCd) === "1",
    linkUrl: /^https?:\/\//i.test(link) ? link : null,
    jurors: [
      ...new Set(
        s(r.pssrpJudgeNms)
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter((x) => x && x !== "null"),
      ),
    ],
    winner: company && company !== "null" ? { company, award: s(r.winPssrpPartinWnpzNm) || null } : null,
    files: [s(r.pssrpReprFile1FileId), s(r.pssrpReprFile2FileId)].filter((x) => /^[0-9a-f-]{20,40}$/i.test(x)),
  };
}

export class EaisClient {
  private cookie = "";
  calls = 0;

  private keep(res: Response) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const kv = c.split(";")[0];
      const k = kv.split("=")[0];
      this.cookie = this.cookie
        .split("; ")
        .filter((x) => x && !x.startsWith(`${k}=`))
        .concat(kv)
        .join("; ");
    }
  }

  /**
   * 세움터 보안장비는 쿠키 없는 첫 요청에 307(같은 주소)과 TMOSHCooKie 쿠키를 준다.
   * fetch가 리다이렉트를 따라가면 그 쿠키를 붙이지 않아 307이 끝없이 반복되므로("redirect count exceeded"),
   * 리다이렉트는 직접 따라가며 매번 쿠키를 붙인다. 307·308은 같은 방식·본문으로 다시 보낸다.
   */
  private async send(url: string, init: RequestInit): Promise<Response> {
    let target = url;
    let method = init.method ?? "GET";
    let body = init.body;
    for (let hop = 0; hop <= 5; hop++) {
      const res = await fetch(target, {
        ...init,
        method,
        body,
        headers: { "User-Agent": UA, ...(this.cookie ? { Cookie: this.cookie } : {}), ...(init.headers ?? {}) },
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(60000),
      });
      this.calls++;
      this.keep(res);
      const loc = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !loc) return res;
      await res.arrayBuffer().catch(() => undefined);
      target = new URL(loc, target).toString();
      if (res.status !== 307 && res.status !== 308) {
        method = "GET";
        body = undefined;
      }
    }
    throw new Error("리다이렉트가 반복됩니다(보안장비 쿠키 처리 실패)");
  }

  private async request(url: string, init: RequestInit = {}, attempts = 3): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await this.send(url, init);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
      } catch (e) {
        if (attempt + 1 >= attempts) throw new Error(`세움터 연결 실패: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      }
    }
  }

  /** 첨부 파일(공고서·지침서 pdf) 받기. 화면의 내려받기 단추가 부르는 주소와 같다. 20MB 넘으면 null */
  async file(fileIdOrUrl: string): Promise<{ name: string; buf: Buffer } | null> {
    const res = await this.send(/^https:\/\/www\.eais\.go\.kr\//.test(fileIdOrUrl) ? fileIdOrUrl : eaisFileUrl(fileIdOrUrl), {});
    if (!res.ok) throw new Error(`첨부 HTTP ${res.status}`);
    // 서버가 UTF-8 파일 이름을 그대로 보내 fetch가 latin1로 읽는다 → 바이트로 되돌려 UTF-8로 다시 읽는다
    const raw = res.headers.get("content-disposition") ?? "";
    const cd = /[\u0080-\u00ff]/.test(raw) && !/[\u0100-\uffff]/.test(raw) ? Buffer.from(raw, "latin1").toString("utf8") : raw;
    let name = "첨부.pdf";
    try {
      name = decodeURI(cd.split("filename=")[1] ?? "").replace(/"/g, "").trim() || name;
    } catch {}
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 20_000_000 ? null : { name, buf };
  }

  /** 상세 화면이 부르는 요청(JSON) */
  async post(path: string, body: unknown): Promise<unknown> {
    const text = await this.request(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/plain, */*", UntClsfCd: "1000", Origin: BASE, Referer: PAGE },
      body: JSON.stringify(body),
    });
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`세움터 상세 응답이 JSON이 아닙니다(${path})`);
    }
  }

  /** 화면을 한 번 열어 세션 쿠키를 받는다(없어도 되지만 화면과 같은 순서로 부른다) */
  async open() {
    await this.request(PAGE);
  }

  /** 진행상태 하나의 전체 목록 */
  async list(stat: EaisStat, max = 20000): Promise<EaisItem[]> {
    const out = new Map<string, EaisItem>();
    for (const r of await this.listRaw(stat, max)) {
      const it = toEaisItem(r, stat);
      if (it) out.set(it.seq, it);
    }
    return [...out.values()];
  }

  /** 세움터가 주는 원래 행(항목 확인용) */
  async listRaw(stat: EaisStat, max = 20000): Promise<Record<string, unknown>[]> {
    const body = {
      pssrpPblancSidoCd: "",
      pssrpPblancMthdCd: "",
      pssrpKikTypeCd: "",
      pssrpPblancPrposCd: "",
      pssrpPblancScale: "",
      pssrpDsgnAmt: "",
      pssrpBildngTypeCd: "",
      pssrpPblancRegYear: "",
      pssrpPblancType: "all",
      condition: "",
      pssrpProgStatNm: stat,
      currentPage: 0,
      countPerPage: max,
      searchActiveYn: "Y",
      gubun: "",
    };
    const text = await this.request(LIST, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/plain, */*",
        UntClsfCd: "1000",
        Origin: BASE,
        Referer: PAGE,
      },
      body: JSON.stringify(body),
    });
    let d: { dataList?: Record<string, unknown>[]; caisMessage?: { resultMessage?: string } };
    try {
      d = JSON.parse(text);
    } catch {
      throw new Error(`세움터 응답이 JSON이 아닙니다: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 80)}`);
    }
    if (!Array.isArray(d.dataList)) throw new Error(`세움터 목록이 없습니다(${stat}): ${d.caisMessage?.resultMessage ?? "응답 형식이 바뀜"}`);
    return d.dataList;
  }
}

/** 공고 상세의 심사위원(소속·직위)과 입상작(당선작·입상작, 사무소 이름). 참가자 대표 이름은 받지 않는다 */
export interface EaisDetail {
  jurors: { name: string; org: string | null; pos: string | null }[];
  prizes: { award: string; company: string; work: string | null }[];
}

export async function eaisDetail(client: EaisClient, seq: string): Promise<EaisDetail> {
  const [jd, pd] = await Promise.all([client.post("/awp/AWPAIA01R04", { pssrpPblancSeqno: seq }), client.post("/awp/AWPAIA01R05", { pssrpPblancSeqno: seq })]);
  const jl = (jd as { dataList?: Record<string, unknown>[] }).dataList ?? [];
  const pl = (pd as { dataMap?: { pssrpPartcptnList?: Record<string, unknown>[] } }).dataMap?.pssrpPartcptnList ?? [];
  const v = (x: unknown) => {
    const t = s(x).replace(/\s+/g, " ").trim();
    return t && t !== "null" ? t : null;
  };
  return {
    jurors: jl.map((r) => ({ name: v(r.pssrpJudgeNm) ?? "", org: v(r.pssrpJudgeBelngNm), pos: v(r.pssrpJudgePosNm) })).filter((j) => j.name),
    // '기타'는 입상하지 못한 참가작(공개 동의한 작품)이라 뺀다
    prizes: pl
      .map((r) => ({ award: v(r.pssrpPartinWnpzNm) ?? "", company: v(r.pssrpPartinOfficeNm) ?? "", work: v(r.pssrpPartinPrdctNm) }))
      .filter((p) => p.company && /당선|입상|우수|가작|장려|등/.test(p.award)),
  };
}

/** 첨부 파일 내려받기 주소(GET, 로그인 없이 받힘. 2026-12-09 확인) */
export const eaisFileUrl = (fileId: string) => `${BASE}/cba/CBAAZD01E01?fileId=${encodeURIComponent(fileId)}`;

/** 세움터 화면 주소(공고별 주소가 없어 목록 화면으로 건다) */
export const EAIS_PAGE = PAGE;
