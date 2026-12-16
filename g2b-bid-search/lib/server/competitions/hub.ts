// 건축HUB(국토교통부 건축서비스산업 정보체계, www.hub.go.kr) '건축 설계공모 공고 및 결과' 수집기.
// 공개 API가 없어 화면이 쓰는 요청을 그대로 보낸다(로그인 없이 열리는 정보만). 요청 사이 0.5초 쉰다.
// - 목록: 화면(HTML)에서 공고번호·차수·진행단계만 읽는다
// - 상세: 화면이 부르는 JSON 요청(공고 정보, 일정, 심사위원, 당선작)을 그대로 부른다
// - 나라장터 공고: 건축HUB '입찰정보'(나라장터 공고를 건축 업종만 모아 보여 주는 화면)에서 "설계공모"로 검색한다
// 담당 공무원 이름·연락처, 심사위원 사진·경력은 받지 않는다. robots.txt 없음(2026-12-07 확인).
import "server-only";

const BASE = "https://www.hub.go.kr";
const LIST = `${BASE}/portal/dps/dsr/idx-dsr-selectDesignPbpPbancList.do`;
const BPI = `${BASE}/portal/pbp/bpi/idx-bpi-list.do`;
const UA = "Mozilla/5.0 (compatible; buildtalk-research)";
// 결과 서류 다운로드(fileDown2.do)는 브라우저 표시가 없는 요청에 500을 준다(2026-12-17 확인). 수집기 이름은 그대로 두고 Chrome 표시만 덧붙인다(대표 결정 2026-12-17)
const DOWN_UA = `${UA} Chrome/131.0.0.0`;
const GAP_MS = 500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const s = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** 심사결과서류 종류와 화면 응답의 열 이름 앞부분(순서가 serverFile01~06 순서) */
const RESULT_KINDS = [
  ["method", "srngLtfr"], // 심사방식 의결서
  ["opinion", "evlRsndc"], // 심사위원별 심사의견(평가 사유서)
  ["vote", "voteRslt"], // 투표결과·평가점수
  ["result", "srngRslt"], // 심사결과(의결서): 순위·업체명, 미입상 포함
  ["review", "rvwOpnnLtfr"], // 전문위원회 검토의견
  ["contact", "priorCntctRptActnStts"], // 사전접촉 신고 조치
] as const;
export type HubResultKind = (typeof RESULT_KINDS)[number][0];
export interface HubResultFile {
  kind: HubResultKind;
  name: string;
  file: string; // 서버 파일 이름(받기 요청에 씀)
}

/** 목록 탭: 진행중 전체 / 완료(결과 미등록) / 완료(결과 등록) */
export const HUB_TABS = [
  { tabNo: "2", schdlSn: "0", status: "ongoing" as const },
  { tabNo: "3", schdlSn: "2", status: "done" as const },
  { tabNo: "4", schdlSn: "2", status: "done" as const },
];

export interface HubListItem {
  pbpNo: string;
  cycl: number;
  step: string; // 진행단계 코드 (화면 내부값)
  mode: string; // C: 공고 상세 / I: 결과 상세
  title: string;
  status: "ongoing" | "done";
}

export interface HubInfo {
  title: string;
  method: string | null;
  usage: string | null;
  scale: number | null;
  archAct: string | null;
  org: string | null;
  orgType: string | null;
  location: string | null;
  sggCd: string | null;
  totalCost: number | null;
  constructCost: number | null;
  designFee: number | null;
  noticeAt: string | null;
  reviewDate: string | null;
  dept: string | null;
  purpose: string | null;
  intl: boolean;
  repbp: boolean;
  step: string | null;
}

export interface HubJuror {
  judgeNo: string;
  name: string;
  org: string | null;
  position: string | null;
  reserve: boolean;
  fields: string[];
}

export interface HubWinner {
  prwinSn: number;
  award: string | null;
  company: string | null;
  designer: string | null;
  isWinner: boolean;
  description: string | null;
  /** 공동응모 사무소(상세의 '공동참여자'). 단독응모면 빈 배열 */
  partners: string[];
}

/** "주식회사 품은건축사사무소(이승철), 가온건축사사무소(고성기)" → 사무소 이름만(괄호 안 대표 건축사 이름은 버린다) */
export function partnerNames(v: string): string[] {
  if (!v || /단독\s*응모/.test(v)) return [];
  return v
    .replace(/\(\s*[가-힣]{2,5}\s*(?:[,·]\s*[가-힣]{2,5}\s*)*\)/g, "")
    .split(/\s*[,/]\s*|\n/)
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter((x) => x.length >= 2);
}

export interface BpiItem {
  no: string;
  ord: string;
  title: string;
  location: string | null;
  org: string | null;
  price: number | null;
  postDate: string | null;
  closeDate: string | null;
}

const num = (v: unknown) => {
  const n = Number(s(v).replace(/[^\d.]/g, ""));
  return s(v) && Number.isFinite(n) ? n : null;
};

/** 건축HUB 결과 서류 다운로드 실패(사이트 장애·요청 방식 변경). 서류 탓이 아니므로 수집 쪽은 표시 없이 멈춘다 */
export class HubDownloadError extends Error {}

export class HubClient {
  private cookie = "";
  private csrf = "";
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

  /** 요청 하나. 연결이 끊기면 몇 번 다시 시도한다 */
  private async request(url: string, init: RequestInit = {}, attempts = 3): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      await sleep(GAP_MS);
      try {
        const res = await fetch(url, {
          ...init,
          headers: { "User-Agent": UA, ...(this.cookie ? { Cookie: this.cookie } : {}), ...(init.headers ?? {}) },
          cache: "no-store",
          signal: AbortSignal.timeout(30000),
        });
        this.calls++;
        this.keep(res);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
      } catch (e) {
        if (attempt + 1 >= attempts) throw new Error(`건축HUB 연결 실패: ${(e as Error).message}`);
        await sleep(2000 * 2 ** attempt);
      }
    }
  }

  /** 목록 화면을 열어 세션 쿠키와 보안 토큰을 받는다 */
  async open() {
    const html = await this.request(LIST);
    const token = html.match(/name="_csrf"[^>]*content="([^"]+)"/)?.[1];
    if (!token) throw new Error("건축HUB 보안 토큰을 찾지 못했습니다(화면 구조가 바뀌었을 수 있음).");
    this.csrf = token;
  }

  private form(url: string, params: Record<string, string>) {
    return this.request(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: url },
      body: new URLSearchParams({ _csrf: this.csrf, ...params }),
    });
  }

  private async json<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const text = await this.request(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json;charset=UTF-8",
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "X-CSRF-TOKEN": this.csrf,
        Referer: LIST,
      },
      body: JSON.stringify({ ...body, _csrf: this.csrf }),
    });
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`건축HUB 응답이 JSON이 아닙니다(${path}): ${textOf(text).slice(0, 80)}`);
    }
  }

  /** 목록 한 쪽. 빈 배열이면 끝 */
  async listPage(tab: (typeof HUB_TABS)[number], page: number): Promise<HubListItem[]> {
    const html = await this.form(LIST, { tabNo: tab.tabNo, schdlSn: tab.schdlSn, pageIndex: String(page) });
    const out = new Map<string, HubListItem>();
    const re = /fnDprDesignDtlInfo\('([A-Z0-9]+)','(\d+)','(\d+)','([A-Z])'\);">([^<]{2,})</g;
    for (let m = re.exec(html); m; m = re.exec(html)) {
      const key = `${m[1]}|${m[2]}`;
      if (!out.has(key)) out.set(key, { pbpNo: m[1], cycl: Number(m[2]), step: m[3], mode: m[4], title: textOf(m[5]), status: tab.status });
    }
    return [...out.values()];
  }

  /** 탭의 모든 쪽. 같은 쪽이 반복되거나, stop(이번 쪽 항목)이 true 면 멈춘다(이미 받은 것만 나오는 쪽) */
  async listAll(tab: (typeof HUB_TABS)[number], stop?: (items: HubListItem[]) => boolean, maxPages = 80): Promise<HubListItem[]> {
    const all = new Map<string, HubListItem>();
    for (let page = 1; page <= maxPages; page++) {
      const items = await this.listPage(tab, page);
      const before = all.size;
      for (const it of items) all.set(`${it.pbpNo}|${it.cycl}`, it);
      if (!items.length || all.size === before) break;
      if (stop?.(items)) break;
    }
    return [...all.values()];
  }

  async info(pbpNo: string, cycl: number): Promise<HubInfo> {
    const d = await this.json<{ drmChoiceReqVO?: Record<string, unknown> }>("/portal/dps/drm/idx-drm-designPbpInfo.do", {
      designPbpNo: pbpNo,
      cycl: String(cycl),
    });
    const v = d.drmChoiceReqVO;
    if (!v) throw new Error(`공고 정보가 없습니다(${pbpNo})`);
    return {
      title: s(v.designPbpNm),
      method: s(v.pbpWayNm) || null,
      usage: s(v.bdstMnUsgNm) || null,
      scale: num(v.bdstScale),
      archAct: s(v.archActNm) || null,
      org: s(v.orderInstNm) || null,
      orgType: s(v.instTypeNm) || null,
      location: s(v.pstnNm) || null,
      sggCd: s(v.pstnSggCd) || null,
      totalCost: num(v.tolPjtco),
      constructCost: num(v.prnmntCsco),
      designFee: num(v.prnmntDsco),
      noticeAt: s(v.pbancDt) || null,
      reviewDate: /^\d{4}-\d{2}-\d{2}$/.test(s(v.srngYmd)) ? s(v.srngYmd) : null,
      dept: [s(v.ogdpInstNm), s(v.deptNm)].filter(Boolean).join(" / ") || null,
      purpose: s(v.prpsCn).replace(/\r/g, "") || null,
      intl: s(v.intlPbpYn) === "Y",
      repbp: s(v.repbpYn) === "Y",
      step: s(v.prgrsStepCd) || null,
    };
  }

  async schedule(pbpNo: string, cycl: number): Promise<{ name: string; date: string }[]> {
    const d = await this.json<{ pbpSchdlList?: Record<string, unknown>[] }>("/portal/dps/dpr/idx-dpr-selectDesignPbpSchdlList.do", {
      designPbpNo: pbpNo,
      cycl: String(cycl),
    });
    return (d.pbpSchdlList ?? []).map((x) => ({ name: s(x.schdlNm), date: s(x.schdlDt) })).filter((x) => x.name);
  }

  async jurors(pbpNo: string, cycl: number): Promise<HubJuror[]> {
    const d = await this.json<{ designPbpJdgInfoList?: Record<string, unknown>[] }>("/portal/dps/jdp/idx-jdp-designPbpJdgInfo.do", {
      designPbpNo: pbpNo,
      cycl: String(cycl),
    });
    return (d.designPbpJdgInfoList ?? [])
      .map((x) => ({
        judgeNo: s(x.jdgNo),
        name: s(x.nm),
        org: s(x.ogdpNm) || null,
        position: s(x.jbpsNm) || null,
        reserve: s(x.rsrvYn) !== "N" && s(x.rsrvYn) !== "",
        fields: [x.telgmFld1Nm, x.telgmFld2Nm, x.telgmFld3Nm].map(s).filter(Boolean),
      }))
      .filter((x) => x.judgeNo && x.name);
  }

  async winners(pbpNo: string, cycl: number): Promise<HubWinner[]> {
    const d = await this.json<{ prwinPdtList?: Record<string, unknown>[] }>("/portal/dps/dpr/idx-dpr-designPbpPrwinPdtList.do", {
      designPbpNo: pbpNo,
      cycl: String(cycl),
    });
    const out: HubWinner[] = [];
    for (const [i, x] of (d.prwinPdtList ?? []).entries()) {
      const prwinSn = Number(x.prwinSn) || i + 1;
      // 공동응모 사무소는 입상작 상세에만 있다(2026-12-16 확인, 입상작의 약 절반이 공동응모)
      const dtl = await this.json<{ prwinPdtDtlList?: Record<string, unknown>[] }>("/portal/dps/dpr/idx-dpr-designPbpPrwinPdtDtlList.do", {
        designPbpNo: pbpNo,
        cycl: String(cycl),
        prwinSn: String(prwinSn),
      }).catch(() => ({ prwinPdtDtlList: [] }));
      out.push({
        prwinSn,
        award: s(x.wnpzNm) || null,
        company: s(x.rprsBzentyNm) || null,
        designer: s(x.rprsDsgnrNm) || null,
        isWinner: s(x.prwinYn) === "Y",
        description: textOf(s(x.pdtExpln)) || null,
        partners: partnerNames(s(dtl.prwinPdtDtlList?.[0]?.copertnPtcpBzentyList)),
      });
    }
    return out;
  }

  /**
   * 결과 화면의 '심사결과서류' 목록(2026-12-16 확인). 파일은 PDF이고 로그인 없이 받힌다.
   * 서버 파일 이름 serverFile01~06 은 아래 순서로 짝지어 나온다(심사방식 의결서, 심사위원별 심사의견, 투표결과, 심사결과, 전문위원회 검토, 사전접촉 신고)
   */
  async results(pbpNo: string, cycl: number): Promise<HubResultFile[]> {
    const d = await this.json<{ srngRsltRecInfo2?: Record<string, unknown> }>("/portal/dps/rec/select-srng-rslt-and-rec-info.do", {
      designPbpNo: pbpNo,
      cycl: String(cycl),
    });
    const o = d.srngRsltRecInfo2 ?? {};
    return RESULT_KINDS.flatMap(([kind, key], i) => {
      const name = s(o[`${key}AtchFileNm`]);
      const file = s(o[`serverFile0${i + 1}`]);
      return name && file && file !== "null" ? [{ kind, name, file }] : [];
    });
  }

  /** 결과 서류 한 개(PDF) */
  async resultFile(file: string): Promise<Buffer> {
    for (let attempt = 0; ; attempt++) {
      await sleep(GAP_MS);
      try {
        const res = await fetch(`${BASE}/cmm/fms/fileDown2.do`, {
          method: "POST",
          headers: {
            "User-Agent": DOWN_UA,
            "Content-Type": "application/json;charset=UTF-8",
            ...(this.cookie ? { Cookie: this.cookie } : {}),
            ...(this.csrf ? { "X-CSRF-TOKEN": this.csrf } : {}),
            Referer: LIST,
          },
          body: JSON.stringify({ srvrFileNm: file }),
          cache: "no-store",
          signal: AbortSignal.timeout(40000),
        });
        this.calls++;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 25_000_000) throw new Error("파일이 너무 큽니다");
        return buf;
      } catch (e) {
        if (attempt >= 1) throw new HubDownloadError(`건축HUB 결과 서류 받기 실패: ${(e as Error).message}`);
        await sleep(2000);
      }
    }
  }

  /** 건축HUB '입찰정보'(나라장터 공고) 검색. startDay~endDay: YYYY-MM-DD (게시일) */
  async searchBpi(keyword: string, startDay: string, endDay: string, maxPages = 20): Promise<BpiItem[]> {
    const all = new Map<string, BpiItem>();
    const seen = new Set<string>();
    for (let page = 1; page <= maxPages; page++) {
      const html = await this.form(BPI, { searchKeyword: keyword, bpiAllKeyword: keyword, startDay, endDay, pageIndex: String(page) });
      const blocks = html.split('<p class="num">').slice(1);
      const before = seen.size;
      for (const b of blocks) {
        const m = b.match(/fnIdxBpiDetail\('([^']+)','([^']+)'\)">([^<]+)</);
        if (!m) continue;
        seen.add(`${m[1]}|${m[2]}`);
        const it: BpiItem = {
          no: m[1],
          ord: m[2],
          title: textOf(m[3]),
          location: textOf(b.match(/<p class="city">([\s\S]*?)<\/p>/)?.[1] ?? "") || null,
          org: textOf(b.match(/<p class="detail">([\s\S]*?)<\/p>/)?.[1] ?? "") || null,
          price: num(textOf(b.match(/ico-price">[^<]*<\/i>([\s\S]*?)<\/div>/)?.[1] ?? "")),
          postDate: b.match(/게시일 : (\d{4}-\d{2}-\d{2})/)?.[1] ?? null,
          closeDate: b.match(/마감일 : (\d{4}-\d{2}-\d{2})/)?.[1] ?? null,
        };
        // 같은 공고의 여러 차수(정정공고)는 마지막 차수 하나만 남긴다
        const cur = all.get(it.no);
        if (!cur || it.ord > cur.ord) all.set(it.no, it);
      }
      if (!blocks.length || seen.size === before) break;
    }
    return [...all.values()];
  }
}
