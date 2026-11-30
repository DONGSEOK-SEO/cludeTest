// 디딤돌 R&D 선정기업 화면·서버 공용 형식

export interface DidimdolQuery {
  year: string; // 기준년도, 빈 값이면 전체
  q: string; // 과제명·기업명·연구책임자 검색
  track: string; // 내역사업명(첫걸음/도약 등), 빈 값이면 전체
  sort: "year" | "funds";
  page: number;
}

export interface DidimdolItem {
  id: string;
  project_number: string;
  title: string;
  company: string | null;
  manager: string | null;
  budget_project: string | null;
  bigproject_title: string | null;
  track: string | null;
  ministry: string | null;
  manage_agency: string | null;
  project_year: number | null;
  period_start: string | null;
  period_end: string | null;
  government_funds: string | number | null;
  total_funds: string | number | null;
  teaser: string | null;
}

export interface DidimdolListResult {
  rows: DidimdolItem[];
  total: number;
  page: number;
  size: number;
  companyCount: number;
  tracks: string[];
  years: number[];
  companies: { company: string; n: number; totalFunds: number }[];
  lastCollect: { finished_at: string | null; total_hits: number | null; ok: boolean | null } | null;
}

/** NTIS 과제상세페이지 링크 생성 (허용 항목 밖의 정보는 원문에서 확인) */
export const ntisDetailUrl = (projectNumber: string) => `https://www.ntis.go.kr/project/pjtInfo.do?pjtId=${projectNumber}`;

/** [수집] 버튼 요청 상태 (개발자 전용) */
export interface CollectRequestState {
  status: "idle" | "pending" | "running" | "done" | "failed";
  requestedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  /** 직전 수집 결과 */
  last?: { finishedAt: string; ok: boolean; fetched: number; total: number };
}
