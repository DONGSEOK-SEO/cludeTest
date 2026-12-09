// 건축 설계공모 화면·서버 공용 형식

export interface CompetitionQuery {
  status: "" | "ongoing" | "done"; // 진행중 / 완료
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
  jurors: Juror[];
  winners: Winner[];
}

export interface JurorHistory {
  juror: { judge_no: string; name: string; org: string | null; position: string | null; fields: string[] };
  rows: (Pick<CompetitionItem, "id" | "pbp_no" | "title" | "org_name" | "notice_at" | "review_date" | "status" | "winner_company" | "url"> & {
    reserve: boolean;
  })[];
}

export const STATUS_LABEL = { ongoing: "진행중", done: "완료" } as const;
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
