// 상단 메뉴: 입찰·낙찰 조회 / 지자체 수의계약 / 디딤돌 R&D 선정기업 / 건축 설계공모(설계공모·심사위원·건축가)
import Link from "next/link";

export type NavKey = "bids" | "contracts" | "didimdol" | "competitions" | "juries" | "architects";

export default function SiteNav({ active }: { active: NavKey }) {
  const comp = active === "competitions" || active === "juries" || active === "architects";
  return (
    <nav className="site-nav" aria-label="메뉴">
      <Link href="/" aria-current={active === "bids" ? "page" : undefined}>
        입찰·낙찰 조회
      </Link>
      <Link href="/contracts" aria-current={active === "contracts" ? "page" : undefined}>
        지자체 수의계약
      </Link>
      <Link href="/didimdol" aria-current={active === "didimdol" ? "page" : undefined}>
        디딤돌 R&D 선정기업
      </Link>
      <div className="nav-group">
        <Link href="/competitions" aria-current={comp ? "page" : undefined}>
          건축 설계공모 ▾
        </Link>
        <div className="nav-sub" role="menu">
          <Link href="/competitions" role="menuitem" aria-current={active === "competitions" ? "page" : undefined}>
            설계공모
          </Link>
          <Link href="/competitions/juries" role="menuitem" aria-current={active === "juries" ? "page" : undefined}>
            심사위원
          </Link>
          <Link href="/competitions/architects" role="menuitem" aria-current={active === "architects" ? "page" : undefined}>
            건축가
          </Link>
        </div>
      </div>
    </nav>
  );
}

/** 건축 설계공모 화면들 위의 하위 메뉴(설계공모 / 심사위원 / 건축가) */
export function CompetitionsSubNav({ active }: { active: "competitions" | "juries" | "architects" }) {
  return (
    <nav className="sub-nav" aria-label="건축 설계공모 하위 메뉴">
      <Link href="/competitions" aria-current={active === "competitions" ? "page" : undefined}>
        설계공모
      </Link>
      <Link href="/competitions/juries" aria-current={active === "juries" ? "page" : undefined}>
        심사위원
      </Link>
      <Link href="/competitions/architects" aria-current={active === "architects" ? "page" : undefined}>
        건축가
      </Link>
    </nav>
  );
}
