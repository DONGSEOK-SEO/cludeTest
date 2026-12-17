// 건축 설계공모 화면·서버 공용 형식

export interface CompetitionQuery {
  status: "" | "ongoing" | "done" | Phase; // 진행중(전체) / 완료 / 진행 단계
  q: string; // 공모명·발주기관
  juror: string; // 심사위원 이름
  winner: string; // 당선·입상 업체
  method: string; // 공모방식 (일반/제안/2단계 …)
  usage: string; // 건축물 주용도
  sido: string; // 위치 시도
  source: "" | "hub" | "eais" | "seoul" | "g2b";
  from: string; // 공고일 YYYY-MM-DD
  to: string;
  page: number;
}

export interface CompetitionItem {
  id: string;
  source: "hub" | "eais" | "seoul" | "g2b";
  pbp_no: string; // 건축HUB 공고번호 또는 나라장터 공고번호
  cycl: string;
  title: string;
  method: string | null;
  usage: string | null;
  scale_m2: string | number | null;
  arch_act: string | null;
  org_name: string | null;
  org_type: string | null;
  location: string | null;
  sido: string | null;
  total_cost: string | number | null;
  construct_cost: string | number | null;
  design_fee: string | number | null;
  notice_at: string | null; // YYYY-MM-DD HH:MI
  reg_end: string | null; // 참가등록 마감
  submit_end: string | null; // 공모안 제출 마감
  review_date: string | null; // 심사일
  announce_date: string | null; // 당선작 발표
  status: "ongoing" | "done";
  phase: Phase | null; // 진행 단계(날짜로 계산). 진행중인데 날짜가 하나도 없으면 null
  has_result: boolean;
  juror_names: string | null; // 목록용 (쉼표로 이은 이름)
  winner_company: string | null; // 1등(당선작) 업체
  url: string;
  link_url: string | null; // 발주기관 공고 원문(세움터)
}

export interface CompetitionListResult {
  rows: CompetitionItem[];
  total: number;
  page: number;
  size: number;
  methods: string[];
  usages: string[];
  sidos: string[];
  lastCollect: { finished_at: string | null; ok: boolean | null } | null;
}

export interface Juror {
  judge_no: string;
  name: string;
  org: string | null;
  position: string | null;
  reserve: boolean;
  fields: string[];
  history_count: number; // 이 DB에 있는 심사 참여 공모 수
}

export interface Winner {
  rank_sn: number;
  award: string | null;
  company: string | null;
  designer: string | null;
  is_winner: boolean;
  description: string | null;
}

export interface CompetitionDetail {
  item: CompetitionItem;
  purpose: string | null;
  dept: string | null;
  schedule: { name: string; date: string }[];
  /** 참가등록 시작·방식, 작품 접수 방식, 참가자격, 대지면적(㎡) */
  extra: { regStart?: string; regWay?: string; submitWay?: string; qualify?: string; siteArea?: number };
  jurors: Juror[];
  winners: Winner[];
  /** 건축HUB 심사결과(의결서)에 적힌 참가 사무소(미입상 포함). prize: 당선·입상 목록에도 있는 사무소 */
  entrants: { name: string; prize: boolean }[];
  /** 건축HUB 심사결과서류(심사결과·심사위원별 심사의견 등). /api/competitions/hub-file?id=&kind= 로 연다 */
  resultFiles: { kind: string; name: string }[];
  /** 건축HUB 심사평(심사의견 PDF 글자). ocr: 스캔본을 글자 인식으로 읽음(틀린 글자 있을 수 있음) */
  opinion: { text: string; md: string; ocr: boolean } | null;
  /** 응모작 수(심사의견서의 심사번호 가짓수로 어림). 모르면 null */
  entryCount: number | null;
}

export interface JurorHistory {
  juror: { judge_no: string; name: string; org: string | null; position: string | null; fields: string[] };
  rows: (Pick<CompetitionItem, "id" | "pbp_no" | "title" | "org_name" | "notice_at" | "review_date" | "status" | "winner_company" | "url"> & {
    reserve: boolean;
  })[];
}

export const STATUS_LABEL = { ongoing: "진행중", done: "완료" } as const;

/**
 * 진행 단계(스코어러의 진행상태와 비슷하게). 공고일·참가등록 마감·제출 마감·심사일로 계산한다.
 * 예정(공고 전) → 참가등록중 → 작품제출중(등록 마감 뒤 제출 마감까지) → 심사대기중(제출 마감 뒤 결과 전) → 완료
 */
export type Phase = "upcoming" | "register" | "submit" | "review" | "done";
export const PHASES: Phase[] = ["upcoming", "register", "submit", "review", "done"];
export const PHASE_LABEL: Record<Phase, string> = {
  upcoming: "예정",
  register: "참가등록중",
  submit: "작품제출중",
  review: "심사대기중",
  done: "완료",
};
export const isPhase = (v: string): v is Phase => (PHASES as string[]).includes(v);

/** 마감 시각 문자열. 날짜만 있으면 그날 끝(23:59)까지로 본다 */
const endOf = (v: string | null | undefined) => (!v ? null : v.length === 10 ? `${v} 23:59` : v.slice(0, 16));

/** 화면·시험용 같은 계산(서버 SQL의 PHASE_SQL과 규칙이 같아야 한다). now는 한국 시각 "YYYY-MM-DD HH:MI" */
export function competitionPhase(
  d: Pick<CompetitionItem, "status" | "has_result" | "notice_at" | "reg_end" | "submit_end" | "review_date">,
  now: string,
): Phase | null {
  const today = now.slice(0, 10);
  if (d.has_result) return "done";
  if (d.review_date && d.review_date < today) return "done";
  if (d.notice_at && d.notice_at.slice(0, 16) > now) return "upcoming";
  const reg = endOf(d.reg_end);
  const sub = endOf(d.submit_end);
  if (reg && reg >= now) return "register";
  if (sub && sub >= now) return "submit";
  // 수집기는 제출 마감이 지나면 '완료'로 바꾸므로, 심사일이 남아 있으면 그 상태값보다 심사일을 믿는다
  if (d.review_date) return "review";
  if (d.status === "done") return "done";
  if (reg || sub) return "review";
  return null;
}

export const SOURCE_LABEL = { hub: "건축HUB", eais: "세움터", seoul: "프로젝트 서울", g2b: "나라장터" } as const;

/** 건축HUB 설계공모 상세 화면 (로그인 없이 열림). 결과가 나온 공모는 결과 화면(detailMode=I) */
export const hubDetailUrl = (pbpNo: string, cycl: string | number, result = false) =>
  `https://www.hub.go.kr/portal/dps/dpr/idx-dpr-selectDprDesignDtlInfo.do?designPbpNo=${encodeURIComponent(pbpNo)}&cycl=${cycl}&detailMode=${
    result ? "I" : "C"
  }`;

/** 세움터 공공건축 설계공모 목록 화면 (공고별 주소가 없음) */
export const EAIS_LIST_URL = "https://www.eais.go.kr/moct/awp/aia01/AWPAIA01L01";

/** 나라장터 공고 상세 */
export const g2bNoticeUrl = (no: string, ord: string) => `https://www.g2b.go.kr/link/PNPE027_01/single/?bidPbancNo=${no}&bidPbancOrd=${ord}`;

/* ---------------- 심사위원 목록·상세 ---------------- */

export interface JurorQuery {
  q: string; // 이름·소속
  sort: "recent" | "count" | "m12";
  page: number;
}

/** 심사위원 목록 한 줄(스코어러 심사위원 목록과 같은 칸) */
export interface JurorListRow {
  judge_no: string;
  name: string;
  org: string | null;
  appoint: number; // 위촉 횟수(예비 제외)
  reserve: number; // 예비 횟수
  m12: number; // 최근 12·6·3·1개월 위촉(예비 제외, 공고일 기준)
  m6: number;
  m3: number;
  m1: number;
  last_id: string; // 가장 최근 위촉 공모
  last_title: string;
  last_notice: string | null;
  last_review: string | null;
  last_phase: Phase | null;
  last_status: "ongoing" | "done";
  last_sido: string | null;
  last_method: string | null;
  last_act: string | null;
  last_usage: string | null;
}

export interface JurorListResult {
  rows: JurorListRow[];
  total: number;
  page: number;
  size: number;
}

export interface JurorCount {
  key: string;
  n: number;
}

export interface JurorDetail {
  juror: { judge_no: string; name: string; org: string | null; orgs: string[]; position: string | null; fields: string[] };
  stats: {
    appoint: number;
    reserve: number;
    sidos: JurorCount[]; // 위촉 공모 지역(시도)별
    usages: JurorCount[]; // 위촉 공모 주용도별
    methods: JurorCount[];
  };
  coJurors: { judge_no: string; name: string; org: string | null; n: number }[]; // 같은 공모에 함께 위촉된 심사위원
  coJurorTotal: number;
  winners: { company: string; n: number }[]; // 위촉된 공모의 당선(1등) 업체
  prizes: { company: string; n: number }[]; // 위촉된 공모의 입상(2등 이하) 업체(건축HUB 공모만 있음)
  /** 위촉된 공모의 당선·입상 사무소(사무소별 한 줄). same: 사무소 소재지가 공모 지역과 같은 횟수, sido: 대한건축사협회 주소의 시도 */
  firms: { key: string; name: string; sido: string | null; win: number; prize: number; winSame: number; prizeSame: number }[];
  /** 규모 비교용: 전체 공모의 중앙값(연면적 ㎡, ㎡당 공사비·설계비 원) */
  scaleRef: { area: number | null; costPerM2: number | null; feePerM2: number | null };
  rows: (Pick<CompetitionItem, "id" | "title" | "org_name" | "notice_at" | "review_date" | "status" | "phase" | "sido" | "method" | "arch_act" | "usage" | "winner_company" | "url" | "source" | "scale_m2" | "construct_cost" | "design_fee"> & {
    reserve: boolean;
    jurors: { judge_no: string; name: string; reserve: boolean }[];
  })[];
}

export interface ArchitectQuery {
  q: string; // 사무소 이름
  sort: "recent" | "count" | "m12" | "win";
  page: number;
}

/** 건축가(건축사사무소) 목록 한 줄(스코어러 건축가 목록과 같은 칸) */
export interface ArchitectListRow {
  key: string; // 이름을 맞춘 값((주)·띄어쓰기·기호를 뺀 이름). 상세 주소에 쓴다
  name: string;
  win: number; // 당선(1등) 횟수
  prize: number; // 입상(당선 포함) 횟수
  m12: number; // 최근 12·6·3·1개월 입상(공고일 기준)
  m6: number;
  m3: number;
  m1: number;
  office_sido: string | null; // 대한건축사협회에 등록된 사무소 주소의 시·도 시·군·구
  last_id: string; // 가장 최근 입상 공모
  last_title: string;
  last_award: string | null;
  last_win: boolean;
  last_notice: string | null;
  last_review: string | null;
  last_phase: Phase | null;
  last_status: "ongoing" | "done";
  last_sido: string | null;
  last_method: string | null;
  last_act: string | null;
  last_usage: string | null;
}

export interface ArchitectListResult {
  rows: ArchitectListRow[];
  total: number;
  page: number;
  size: number;
}

/** 대한건축사협회 건축사검색에서 찾은 사무소 정보 */
export interface ArchitectOffice {
  status: "ok" | "none" | "ambiguous" | "error";
  ceo: string | null; // 협회에 등록된 건축사(대표) 이름
  office: string | null; // 협회 등록 사무소명
  address: string | null;
  tel: string | null;
  candidates: { ceo: string; office: string; address: string }[]; // 같은 이름 사무소가 여럿이라 고르지 못했을 때
  checked_at: string | null;
}

export interface ArchitectDetail {
  architect: { key: string; name: string; names: string[]; designers: string[] };
  office: ArchitectOffice | null;
  stats: {
    win: number;
    prize: number;
    sidos: JurorCount[];
    usages: JurorCount[];
    methods: JurorCount[];
    acts: JurorCount[];
  };
  linkedJurors: { judge_no: string; name: string; appoint: number; reserve: number }[]; // 소속이 이 사무소인 심사위원
  jurorLinks: { judge_no: string; name: string; org: string | null; n: number; win: number }[]; // 이 사무소가 입상한 공모를 자주 심사한 위원
  coFirms: { key: string; name: string; n: number }[]; // 같은 공모에서 함께 입상한 사무소
  scaleRef: { area: number | null; costPerM2: number | null; feePerM2: number | null }; // 전체 공모 중앙값
  rows: (Pick<CompetitionItem, "id" | "title" | "org_name" | "notice_at" | "review_date" | "status" | "phase" | "sido" | "method" | "arch_act" | "usage" | "scale_m2" | "construct_cost" | "design_fee" | "url" | "source"> & {
    award: string | null;
    is_winner: boolean;
    prizes: { rank_sn: number; award: string | null; company: string | null; key: string | null }[];
    jurors: { judge_no: string; name: string; reserve: boolean; appoint: number; reserves: number }[];
  })[];
}

/* ---------------- 설계공모 상세 페이지(스코어러 공모 상세처럼): 심사위원 분석 · 공모 분석 ---------------- */

/** 이 공모 심사위원 한 명의 지표(이 DB의 공모 기준) */
export type PctKey = "appoint" | "sido" | "focus" | "scale" | "site" | "fee" | "cost";

export interface InsightJuror {
  judge_no: string;
  appoint: number; // 위촉(예비 제외)
  reserve: number;
  total: number; // 위촉+예비
  same_sido: number; // 이 공모와 같은 시도 공모에 위촉된 횟수
  same_usage: number; // 이 공모와 같은 주용도 공모에 위촉된 횟수
  sido_count: number; // 위촉된 공모의 시도 수(지역 다양성)
  main_sido: string | null; // 가장 많이 위촉된 시도(주 활동 지역)
  top_usage_n: number; // 가장 많은 주용도 위촉 횟수(분야 집중도)
  avg_scale: number | null;
  avg_fee: number | null;
  avg_cost: number | null;
}

export interface InsightGroup {
  key: "all" | "method" | "usage";
  label: string;
  n: number;
  scale: number | null; // 중앙값
  fee: number | null;
  cost: number | null;
  fee_m2: number | null; // ㎡당 설계비
  cost_m2: number | null;
  prep: number | null; // 공고일→제출 마감 평균 일수
}

export type InsightRecent = Pick<CompetitionItem, "id" | "title" | "org_name" | "notice_at" | "status" | "phase" | "usage" | "sido">;

export interface CompetitionInsight {
  files: { name: string; url: string }[];
  org: { count: number; recent: InsightRecent[] }; // 같은 발주처 공모
  jurors: InsightJuror[];
  jurorAvg: { appoint: number | null; sido_count: number | null }; // 이 DB 전체 심사위원 평균(비교용)
  /** 심사위원 지표 평균값 분석: 지표마다 전체 심사위원 중 백분위(0~1). 본 공모 값도 같은 분포에서의 위치 */
  pct: {
    jurors: ({ judge_no: string } & Record<PctKey, number | null>)[];
    other: Record<PctKey, number | null>; // 다른 공모에 위촉된 위원들(위촉 1건마다)의 평균
    mine: Partial<Record<PctKey, number | null>>; // 본 공모의 연면적·대지면적·설계비·공사비
    site: Record<string, number | null>; // 심사위원별 위촉 공모 평균 대지면적(㎡)
  };
  winners: { rank_sn: number; firms: { name: string; key: string }[] }[]; // 당선·입상 업체를 사무소별로 나눈 것(건축가 상세 연결용)
  prepDays: number | null; // 이 공모 준비 기간(공고일→제출 마감)
  groups: InsightGroup[]; // 전체 / 같은 공모방식 / 같은 주용도 (최근 3년)
  quarters: { q: string; usage: number; sido: number }[]; // 최근 8분기 발주 건수(같은 주용도, 같은 시도)
  recentUsage: InsightRecent[];
  recentSido: InsightRecent[];
}
