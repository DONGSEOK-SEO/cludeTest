"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EMPTY_SEARCH, hasCondition, readSearch, searchLabel, searchParams, type Search } from "@/lib/search";
import type { Favorites, Industry, IndustryList, Usage } from "@/lib/types";
import AwardsTab from "./AwardsTab";
import BidsTab from "./BidsTab";
import { errorText, getJson } from "./format";
import IndustryPicker from "./IndustryPicker";
import SiteNav from "./SiteNav";

type Tab = "bids" | "awards";

/** 검색 칸에 입력 중인 값(추정가격은 만원 단위로 입력) */
interface Draft {
  name: string;
  no: string;
  ntce: string;
  dmnd: string;
  pmin: string;
  pmax: string;
}

const EMPTY_DRAFT: Draft = { name: "", no: "", ntce: "", dmnd: "", pmin: "", pmax: "" };
const toMan = (won: string) => (won ? String(Math.round(Number(won) / 10000)) : "");
const toWon = (man: string) => {
  const n = Number(man.replace(/[^\d]/g, ""));
  return n > 0 ? String(n * 10000) : "";
};
const draftOf = (s: Search): Draft => ({ name: s.name, no: s.no, ntce: s.ntce, dmnd: s.dmnd, pmin: toMan(s.pmin), pmax: toMan(s.pmax) });

function readUrl(): { search: Search; tab: Tab } {
  const p = new URLSearchParams(window.location.search);
  return { search: readSearch(p), tab: p.get("tab") === "awards" ? "awards" : "bids" };
}

export default function App({ authEnabled }: { authEnabled: boolean }) {
  const [list, setList] = useState<IndustryList | null>(null);
  const [listError, setListError] = useState("");
  const [search, setSearch] = useState<Search>(EMPTY_SEARCH);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [draftError, setDraftError] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [tab, setTab] = useState<Tab>("bids");
  const [usage, setUsage] = useState<Usage | null>(null);
  /** 주소의 조건을 읽은 뒤에만 주소를 고쳐 쓴다(먼저 쓰면 공유 링크의 조건이 지워짐) */
  const [urlRead, setUrlRead] = useState(false);
  const [favorites, setFavorites] = useState<Favorites>({ codes: [], persistent: true });
  const router = useRouter();

  useEffect(() => {
    getJson<Favorites>("/api/favorites").then(setFavorites, () => {});
  }, []);

  /** 자주 쓰는 업종 추가·삭제. 모든 사용자가 같은 목록을 본다 */
  const toggleFavorite = useCallback(async (code: string, add: boolean) => {
    const res = await fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: add ? "add" : "remove", code }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      if (res?.status === 401) window.dispatchEvent(new Event("g2b:auth-required"));
      throw new Error(body?.error?.message ?? "자주 쓰는 업종을 바꾸지 못했습니다.");
    }
    setFavorites(body as Favorites);
  }, []);

  useEffect(() => {
    const toLogin = () => router.push("/login");
    window.addEventListener("g2b:auth-required", toLogin);
    return () => window.removeEventListener("g2b:auth-required", toLogin);
  }, [router]);

  const refreshUsage = useCallback(() => {
    getJson<Usage>("/api/usage").then(setUsage, () => {});
  }, []);

  useEffect(() => {
    // 주소의 ?code=&name=&tab= 등을 읽어 공유한 링크로 바로 열리게 한다
    const u = readUrl();
    /* eslint-disable react-hooks/set-state-in-effect */
    setTab(u.tab);
    setSearch(u.search);
    setDraft(draftOf(u.search));
    if (u.search.ntce || u.search.dmnd || u.search.pmin || u.search.pmax) setShowMore(true);
    setUrlRead(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    getJson<IndustryList & { refreshError?: string }>("/api/industries")
      .then((l) => {
        setList(l);
        if (l.refreshError)
          setListError(`업종 API 갱신에 실패해 저장된 목록을 씁니다 (${l.source === "seed" ? "초기 데이터" : l.updatedAt}).`);
      })
      .catch((e) => setListError(`업종 목록을 불러오지 못했습니다. ${errorText(e)}`))
      .finally(refreshUsage);
  }, [refreshUsage]);

  const industry: Industry | null = useMemo(() => list?.items.find((i) => i.cd === search.code) ?? null, [list, search.code]);
  const badCode = Boolean(list && search.code && !industry);
  const ready = hasCondition(search) && !badCode;
  const searchKey = searchParams(search).toString();
  const label = searchLabel(search, industry?.nm);

  useEffect(() => {
    if (!urlRead) return;
    const p = searchParams(search);
    if (tab === "awards") p.set("tab", "awards");
    const qs = p.toString();
    window.history.replaceState(window.history.state, "", qs ? `?${qs}` : window.location.pathname);
  }, [search, tab, urlRead]);

  /** 입력한 조건으로 검색. 업종은 고르는 즉시 반영되고, 나머지는 [검색]을 눌러야 반영된다 */
  function applyDraft() {
    const pmin = toWon(draft.pmin);
    const pmax = toWon(draft.pmax);
    if (pmin && pmax && Number(pmin) > Number(pmax)) return setDraftError("추정가격 하한이 상한보다 큽니다.");
    const next = readSearch(new URLSearchParams({ ...draft, pmin, pmax, code: search.code }));
    if (draft.no.trim() && !next.no) return setDraftError("공고번호 형식이 잘못됐습니다(예: R26BK01880689).");
    if (!hasCondition(next)) return setDraftError("업종을 고르거나 공고명·기관명·공고번호 중 하나를 입력해 주세요.");
    setDraftError("");
    setSearch(next);
  }

  function resetDraft() {
    setDraft(EMPTY_DRAFT);
    setDraftError("");
    setSearch({ ...EMPTY_SEARCH, code: search.code });
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  }

  const used = usage ? Math.max(usage.calls.bid, usage.calls.award, usage.calls.industry) : 0;
  const onEnter = (e: React.KeyboardEvent) => e.key === "Enter" && applyDraft();
  const field = (k: keyof Draft, placeholder: string, style?: React.CSSProperties, inputMode?: "numeric") => (
    <input
      className="input"
      style={style}
      inputMode={inputMode}
      placeholder={placeholder}
      aria-label={placeholder}
      value={draft[k]}
      onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
      onKeyDown={onEnter}
    />
  );

  return (
    <>
      <header className="brandbar">
        <div className="brandbar-inner">
          <div className="brand">
            <span className="logo">빌드톡</span>
            <span className="brand-divider" aria-hidden="true" />
            <h1>나라장터 입찰·낙찰 조회</h1>
            <SiteNav active="bids" />
          </div>
          <div className="usage" title="이 사이트가 오늘(한국시간) 부른 횟수. 개발계정은 API마다 하루 1,000회까지입니다.">
            <span>오늘 API 호출</span>
            {usage ? (
              <>
                <span className={usage.calls.bid > usage.limit * 0.8 ? "high" : ""}>
                  입찰 <b>{usage.calls.bid}</b>
                </span>
                <span className={usage.calls.award > usage.limit * 0.8 ? "high" : ""}>
                  낙찰 <b>{usage.calls.award}</b>
                </span>
                <span>
                  업종 <b>{usage.calls.industry}</b>
                </span>
                <span>
                  계약 <b>{usage.calls.contract}</b>
                </span>
                <span>/ 각 {usage.limit.toLocaleString()}회</span>
              </>
            ) : (
              <span>-</span>
            )}
            {authEnabled && (
              <button type="button" className="btn chip" onClick={logout}>
                로그아웃
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        <p className="intro">
          업종을 고르거나 공고명·기관명·공고번호로 찾으면 용역 입찰공고와 낙찰 결과를 보여 줍니다. 빌드톡 사내용입니다.
        </p>
        {used > (usage?.limit ?? 1000) * 0.8 && (
          <div className="notice warn">오늘 호출 한도의 80%를 넘었습니다. 긴 기간 조회는 내일로 미루는 것이 좋습니다.</div>
        )}

        <IndustryPicker
          list={list}
          listError={listError}
          selected={industry}
          favorites={favorites.codes}
          favoritesPersistent={favorites.persistent}
          onToggleFavorite={toggleFavorite}
          onSelect={(i) => setSearch({ ...search, code: i.cd })}
          onClear={() => setSearch({ ...search, code: "" })}
        />

        <section className="panel filters" aria-label="검색 조건">
          <div className="filter-row">
            <span className="label">검색</span>
            {field("name", "공고명 (예: 관제탑)", { flex: "1 1 260px" })}
            {field("no", "입찰공고번호 (예: R26BK01880689)", { flex: "0 1 230px" })}
            <button type="button" className="btn primary" onClick={applyDraft}>
              검색
            </button>
            <button type="button" className="btn" onClick={resetDraft}>
              초기화
            </button>
            <button type="button" className="btn" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
              {showMore ? "상세조건 닫기" : "상세조건"}
            </button>
          </div>
          {showMore && (
            <div className="filter-row">
              <span className="label">상세</span>
              {field("ntce", "공고기관 (예: 조달청)", { flex: "1 1 180px" })}
              {field("dmnd", "수요기관 (예: 서울지방항공청)", { flex: "1 1 200px" })}
              <span className="small muted">추정가격</span>
              {field("pmin", "하한", { flex: "0 1 110px" }, "numeric")}
              <span className="small muted">~</span>
              {field("pmax", "상한", { flex: "0 1 110px" }, "numeric")}
              <span className="small muted">만원</span>
            </div>
          )}
          {draftError && <div className="notice error" style={{ margin: "8px 0 0" }}>{draftError}</div>}
          <div className="small muted" style={{ marginTop: 6 }}>
            업종과 함께 쓰면 그 업종 안에서, 업종 없이 쓰면 모든 용역 공고에서 찾습니다. 공고번호를 넣으면 다른 조건 대신 그 공고만 찾습니다.
            {label && (
              <>
                {" "}
                현재 조건: <b>{label}</b>
              </>
            )}
          </div>
        </section>

        {badCode && <div className="notice error">업종 목록에 없는 업종코드입니다: {search.code}. 목록에서 다시 골라 주세요.</div>}

        {ready ? (
          <section className="panel">
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "bids"} onClick={() => setTab("bids")}>
                입찰공고
              </button>
              <button type="button" role="tab" aria-selected={tab === "awards"} onClick={() => setTab("awards")}>
                낙찰 결과
              </button>
            </div>
            {tab === "bids" ? (
              <BidsTab key={`b-${searchKey}`} search={search} label={label} onUsage={refreshUsage} />
            ) : (
              <AwardsTab key={`a-${searchKey}`} search={search} label={label} onUsage={refreshUsage} />
            )}
          </section>
        ) : (
          !badCode && (
            <section className="panel empty">
              위에서 업종을 고르거나 공고명·기관명·공고번호를 입력해 [검색]을 눌러 주세요. 업종명(예: 건축사)이나 업종코드(예: 4817)로 업종을 찾을 수
              있습니다.
            </section>
          )
        )}
      </main>
    </>
  );
}
