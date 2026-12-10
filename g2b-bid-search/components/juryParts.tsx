"use client";
// 심사위원·건축가 목록·상세 화면이 같이 쓰는 머리글·안내 문구
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PHASE_LABEL, STATUS_LABEL, type Phase } from "@/lib/competition-types";
import SiteNav, { CompetitionsSubNav } from "./SiteNav";

export const day = (v: string | null) => (v ? v.slice(2, 10).replaceAll("-", ".") : "");
export const phaseText = (phase: Phase | null, status: "ongoing" | "done") => (phase ? PHASE_LABEL[phase] : STATUS_LABEL[status]);
export const jurorHref = (no: string) => `/competitions/juries/${encodeURIComponent(no)}`;
export const architectHref = (key: string) => `/competitions/architects/${encodeURIComponent(key)}`;

/** 소속 이름으로 직군을 어림한다(꼬리표용) */
export function roleOf(org: string | null) {
  if (!org) return null;
  if (/대학|학과|학부|교수/.test(org)) return "교수";
  if (/건축사|사무소|건축|아키텍|ARCH|architect/i.test(org)) return "건축가";
  if (/시청|도청|구청|군청|교육청|청$|공사|공단|시$|도$|군$|구$|부$|처$|원$/.test(org)) return "공공기관";
  return "기타";
}

export function Disclaimer() {
  return (
    <div className="notice info small">
      위촉 횟수는 공고 때 심사위원으로 공개된 명단(건축HUB·세움터 공개 명단, 공고문·지침서)을 기준으로 이 화면이 모은 공모 안에서만 셉니다. 공고 취소·재공고, 심사결과
      미공개, 불참·회피, 수집 누락·중복 등으로 실제 심사 횟수와 다를 수 있습니다. 세움터는 이름만 공개해서 같은 이름의 다른 사람이 한 사람으로 합쳐질 수 있습니다.
    </div>
  );
}

/** 빌드톡 머리글 + 건축 설계공모 하위 메뉴. 로그인이 풀리면 로그인 화면으로 */
export function JuryShell({ authEnabled, children, active = "juries" }: { authEnabled: boolean; children: React.ReactNode; active?: "competitions" | "juries" | "architects" }) {
  const router = useRouter();
  useEffect(() => {
    const toLogin = () => router.push("/login");
    window.addEventListener("g2b:auth-required", toLogin);
    return () => window.removeEventListener("g2b:auth-required", toLogin);
  }, [router]);
  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  }
  return (
    <>
      <header className="brandbar">
        <div className="brandbar-inner">
          <div className="brand">
            <span className="logo">빌드톡</span>
            <span className="brand-divider" aria-hidden="true" />
            <h1>건축 설계공모</h1>
            <SiteNav active={active} />
          </div>
          {authEnabled && (
            <div className="usage">
              <button type="button" className="btn chip" onClick={logout}>
                로그아웃
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
        <CompetitionsSubNav active={active} />
        {children}
      </main>
    </>
  );
}

export function ArchitectDisclaimer() {
  return (
    <div className="notice info small">
      입상 횟수는 이 화면이 모은 공모의 공개된 심사 결과로 셉니다. 건축HUB 공모는 입상작 전체, 세움터·프로젝트 서울 공모는 당선작(1등)만 공개돼 있어 2등 이하 입상은 빠질 수
      있습니다. 수집 누락·중복, 결과 미공개, 사무소 이름 표기 차이(이름이 다르게 적히면 다른 곳으로 셈) 때문에 실제와 다를 수 있습니다. 대표 건축사·주소는 대한건축사협회
      건축사검색에 등록된 정보입니다.
    </div>
  );
}
