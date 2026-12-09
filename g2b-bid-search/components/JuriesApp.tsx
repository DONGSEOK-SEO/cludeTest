"use client";
// 심사위원 화면: 목록(위촉·예비·기간별 횟수, 최근 위촉 공모)과 한 사람의 상세(핵심 지표, 공동 위촉 위원, 당선·입상 업체, 위촉 공모).
// 모두 건축 설계공모 DB(건축HUB·세움터·프로젝트 서울·나라장터)에서 센 값이다.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  PHASE_LABEL,
  STATUS_LABEL,
  type JurorCount,
  type JurorDetail,
  type JurorListResult,
  type JurorQuery,
  type Phase,
} from "@/lib/competition-types";
import { errorText, getJson } from "./format";
import SiteNav from "./SiteNav";

const day = (v: string | null) => (v ? v.slice(2, 10).replaceAll("-", ".") : "");
const phaseText = (phase: Phase | null, status: "ongoing" | "done") => (phase ? PHASE_LABEL[phase] : STATUS_LABEL[status]);
const SORTS: [JurorQuery["sort"], string][] = [
  ["recent", "최근 위촉순"],
  ["count", "위촉 많은 순"],
  ["m12", "최근 12개월 많은 순"],
];

function Disclaimer() {
  return (
    <div className="notice info small">
      위촉 횟수는 공고 때 심사위원으로 공개된 명단(건축HUB·세움터 공개 명단, 공고문·지침서)을 기준으로 이 화면이 모은 공모 안에서만 셉니다. 공고 취소·재공고, 심사결과
      미공개, 불참·회피, 수집 누락·중복 등으로 실제 심사 횟수와 다를 수 있습니다. 세움터는 이름만 공개해서 같은 이름의 다른 사람이 한 사람으로 합쳐질 수 있습니다.
    </div>
  );
}

export default function JuriesApp({ authEnabled }: { authEnabled: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState<Omit<JurorQuery, "page">>({ q: "", sort: "recent" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<JurorListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [no, setNo] = useState<string | null>(null);

  useEffect(() => {
    const toLogin = () => router.push("/login");
    window.addEventListener("g2b:auth-required", toLogin);
    return () => window.removeEventListener("g2b:auth-required", toLogin);
  }, [router]);

  // 주소의 ?no= 로 상세를 바로 연다. 뒤로가기로 목록·이전 사람으로 돌아간다
  useEffect(() => {
    const read = () => setNo(new URLSearchParams(window.location.search).get("no"));
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  const open = useCallback((judgeNo: string | null) => {
    setNo(judgeNo);
    window.history.pushState(null, "", judgeNo ? `/juries?no=${encodeURIComponent(judgeNo)}` : "/juries");
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const c = new AbortController();
    /* eslint-disable react-hooks/set-state-in-effect */
    setLoading(true);
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    const p = new URLSearchParams({ page: String(page), sort: applied.sort, ...(applied.q ? { q: applied.q } : {}) });
    getJson<JurorListResult>(`/api/juries?${p}`, c.signal)
      .then(setData, (e) => (e as Error).name !== "AbortError" && setError(e))
      .finally(() => setLoading(false));
    return () => c.abort();
  }, [applied, page]);

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;

  return (
    <>
      <header className="brandbar">
        <div className="brandbar-inner">
          <div className="brand">
            <span className="logo">빌드톡</span>
            <span className="brand-divider" aria-hidden="true" />
            <h1>심사위원</h1>
            <SiteNav active="juries" />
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
        {no ? (
          <JurorView key={no} judgeNo={no} onOpen={open} />
        ) : (
          <>
            <Disclaimer />
            <section className="panel filters" aria-label="검색 조건">
              <div className="filter-row">
                <input
                  className="input"
                  placeholder="이름·소속"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      setApplied({ ...applied, q: q.trim() });
                      setPage(1);
                    }
                  }}
                  aria-label="이름·소속 검색"
                />
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    setApplied({ ...applied, q: q.trim() });
                    setPage(1);
                  }}
                >
                  검색
                </button>
                <span className="label" style={{ marginLeft: 12 }}>
                  정렬
                </span>
                {SORTS.map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    className={`btn seg${applied.sort === v ? " on" : ""}`}
                    onClick={() => {
                      setApplied({ ...applied, sort: v });
                      setPage(1);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            <section className="panel" aria-label="심사위원 목록">
              {Boolean(error) && <div className="notice error">{errorText(error)}</div>}
              <p className="small muted">
                {loading ? "불러오는 중…" : data ? `심사위원 ${data.total.toLocaleString()}명` : ""}
              </p>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>이름</th>
                      <th>소속</th>
                      <th>진행상태</th>
                      <th>공고일</th>
                      <th>심사일</th>
                      <th>최근 심사 위촉된 공모명</th>
                      <th>지역</th>
                      <th>공모방식</th>
                      <th>사업범위</th>
                      <th>주용도</th>
                      <th className="num">위촉</th>
                      <th className="num">예비</th>
                      <th className="num">12개월</th>
                      <th className="num">6개월</th>
                      <th className="num">3개월</th>
                      <th className="num">1개월</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.rows ?? []).map((r) => (
                      <tr key={r.judge_no} className="main">
                        <td className="nowrap">
                          <button type="button" className="link-btn" onClick={() => open(r.judge_no)}>
                            {r.name}
                          </button>
                        </td>
                        <td className="org">{r.org}</td>
                        <td className="nowrap">
                          <span className={`tag${(r.last_phase ?? r.last_status) === "done" ? " warn" : ""}`}>{phaseText(r.last_phase, r.last_status)}</span>
                        </td>
                        <td className="nowrap">{day(r.last_notice)}</td>
                        <td className="nowrap">{day(r.last_review)}</td>
                        <td className="name">{r.last_title}</td>
                        <td className="nowrap">{r.last_sido}</td>
                        <td className="nowrap">{r.last_method}</td>
                        <td className="nowrap">{r.last_act ?? "-"}</td>
                        <td className="nowrap">{r.last_usage}</td>
                        <td className="num">{r.appoint}</td>
                        <td className="num">{r.reserve}</td>
                        <td className="num">{r.m12}</td>
                        <td className="num">{r.m6}</td>
                        <td className="num">{r.m3}</td>
                        <td className="num">{r.m1}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pages > 1 && (
                <div className="pager">
                  <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    이전
                  </button>
                  <span className="small">
                    {page.toLocaleString()} / {pages.toLocaleString()} 쪽
                  </span>
                  <button type="button" className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    다음
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}

/** 막대 목록(지역·주용도 분포) */
function Bars({ items, total, max = 8 }: { items: JurorCount[]; total: number; max?: number }) {
  if (!items.length) return <div className="small muted">자료 없음</div>;
  const top = items[0].n;
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
      {items.slice(0, max).map((it) => (
        <li key={it.key} className="small" style={{ display: "grid", gridTemplateColumns: "8.5em 1fr 7em", gap: 8, alignItems: "center" }}>
          <span className="nowrap" style={{ overflow: "hidden", textOverflow: "ellipsis" }} title={it.key}>
            {it.key}
          </span>
          <span style={{ background: "var(--brand-soft)", borderRadius: 4, height: 10 }}>
            <span style={{ display: "block", width: `${(it.n / top) * 100}%`, height: "100%", background: "var(--brand)", borderRadius: 4 }} />
          </span>
          <span className="num">
            {it.n}건 {total ? `(${Math.round((it.n / total) * 100)}%)` : ""}
          </span>
        </li>
      ))}
      {items.length > max && <li className="small muted">외 {items.length - max}개</li>}
    </ul>
  );
}

function CompanyList({ items, empty }: { items: { company: string; n: number }[]; empty: string }) {
  if (!items.length) return <div className="small muted">{empty}</div>;
  return (
    <ul className="files small" style={{ columns: 2, margin: 0 }}>
      {items.slice(0, 60).map((w) => (
        <li key={w.company}>
          {w.company}
          {w.n > 1 && <b> · {w.n}회</b>}
        </li>
      ))}
      {items.length > 60 && <li className="muted">외 {items.length - 60}곳</li>}
    </ul>
  );
}

function JurorView({ judgeNo, onOpen }: { judgeNo: string; onOpen: (no: string | null) => void }) {
  const [d, setD] = useState<JurorDetail | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [allCo, setAllCo] = useState(false);

  useEffect(() => {
    // 사람이 바뀌면 key가 바뀌어 상태가 새로 시작된다(<JurorView key={no}>)
    const c = new AbortController();
    getJson<JurorDetail>(`/api/juries/detail?no=${encodeURIComponent(judgeNo)}`, c.signal).then(setD, (e) => (e as Error).name !== "AbortError" && setErr(e));
    return () => c.abort();
  }, [judgeNo]);

  const back = (
    <button type="button" className="btn chip" onClick={() => onOpen(null)}>
      ← 심사위원 목록
    </button>
  );
  if (err)
    return (
      <>
        {back}
        <div className="notice error">{errorText(err)}</div>
      </>
    );
  if (!d)
    return (
      <>
        {back}
        <p className="small muted">불러오는 중…</p>
      </>
    );

  const { juror: j, stats: s } = d;
  const total = s.appoint + s.reserve;
  const topUsage = s.usages[0];
  const usageKnown = s.usages.reduce((a, b) => a + b.n, 0);
  const coShown = allCo ? d.coJurors : d.coJurors.slice(0, 30);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div>{back}</div>
      <section className="panel">
        <h2 style={{ margin: "0 0 4px" }}>
          {j.name} <span className="small muted">{j.org ?? "소속 미확인"}</span>
        </h2>
        <div className="small muted">
          {[j.position, j.fields.length ? `전문분야 ${j.fields.join(", ")}` : "", j.orgs.length > 1 ? `다른 소속 표기: ${j.orgs.slice(1).join(", ")}` : ""]
            .filter(Boolean)
            .join(" · ")}
        </div>

        <div className="cards" style={{ marginTop: 12 }}>
          <div className="card">
            <div className="k">총 위촉 / 예비</div>
            <div className="v">
              {s.appoint} / {s.reserve}
            </div>
          </div>
          <div className="card">
            <div className="k">지역 다양성</div>
            <div className="v">{s.sidos.length}개 시도</div>
            <div className="small muted">{s.sidos[0] ? `${s.sidos[0].key} ${Math.round((s.sidos[0].n / total) * 100)}%` : ""}</div>
          </div>
          <div className="card">
            <div className="k">심사 분야 집중도</div>
            <div className="v">{topUsage && usageKnown ? `${Math.round((topUsage.n / usageKnown) * 100)}%` : "-"}</div>
            <div className="small muted">{topUsage ? `가장 많은 주용도: ${topUsage.key}` : ""}</div>
          </div>
          <div className="card">
            <div className="k">공동 위촉 심사위원</div>
            <div className="v">{d.coJurorTotal}명</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
          <div>
            <b className="small">위촉 공모 지역</b>
            <Bars items={s.sidos} total={total} />
          </div>
          <div>
            <b className="small">위촉 공모 주용도</b>
            <Bars items={s.usages} total={usageKnown} />
          </div>
        </div>
      </section>

      <section className="panel">
        <h3 style={{ margin: "0 0 4px" }}>&apos;{j.name}&apos; 심사위원의 관계 데이터</h3>
        <div className="notice info small">
          이 위원이 위촉된 공모의 결과를 모은 통계입니다. 참석 여부, 표결·채점 같은 심사의 구체적 맥락은 반영하지 않으니, 정확한 심사 내용은 공개된 평가 자료를
          확인하세요.
        </div>

        <b className="small">당선 건축가 (총 {d.winners.length}곳)</b>
        <CompanyList items={d.winners} empty="당선 업체 정보가 없습니다(결과 미공개 또는 수집 전)." />

        <div style={{ marginTop: 12 }}>
          <b className="small">입상 건축가 (총 {d.prizes.length}곳)</b>
          <CompanyList items={d.prizes} empty="입상(2등 이하) 업체 정보가 없습니다. 입상 업체는 건축HUB 공모만 공개됩니다." />
        </div>

        <div style={{ marginTop: 12 }}>
          <b className="small">공동 위촉 심사위원 (총 {d.coJurorTotal}명)</b>
          <div className="table-wrap" style={{ marginTop: 4 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>소속</th>
                  <th className="num">함께 위촉</th>
                </tr>
              </thead>
              <tbody>
                {coShown.map((c) => (
                  <tr key={c.judge_no} className="main">
                    <td className="nowrap">
                      <button type="button" className="link-btn" onClick={() => onOpen(c.judge_no)}>
                        {c.name}
                      </button>
                    </td>
                    <td className="org">{c.org}</td>
                    <td className="num">{c.n}회</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.coJurors.length > coShown.length && (
            <button type="button" className="link-btn small" onClick={() => setAllCo(true)}>
              {d.coJurors.length - coShown.length}명 더 보기
            </button>
          )}
        </div>
      </section>

      <section className="panel">
        <h3 style={{ margin: "0 0 8px" }}>심사위원으로 위촉된 공모 (총 {d.rows.length}건)</h3>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>공모명</th>
                <th>위촉</th>
                <th>진행상태</th>
                <th>발주처</th>
                <th>공고일</th>
                <th>심사일</th>
                <th>지역</th>
                <th>방식</th>
                <th>사업범위</th>
                <th>주용도</th>
                <th>당선</th>
                <th>함께 위촉된 위원</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.id} className="main">
                  <td className="name">
                    <a href={r.url} target="_blank" rel="noreferrer">
                      {r.title}
                    </a>
                  </td>
                  <td className="nowrap">{r.reserve ? <span className="tag warn">예비</span> : "위촉"}</td>
                  <td className="nowrap">{phaseText(r.phase, r.status)}</td>
                  <td className="org">{r.org_name}</td>
                  <td className="nowrap">{day(r.notice_at)}</td>
                  <td className="nowrap">{day(r.review_date)}</td>
                  <td className="nowrap">{r.sido}</td>
                  <td className="nowrap">{r.method}</td>
                  <td className="nowrap">{r.arch_act ?? "-"}</td>
                  <td className="nowrap">{r.usage}</td>
                  <td className="winner">{r.winner_company}</td>
                  <td className="small">
                    {r.jurors
                      .filter((x) => x.judge_no !== j.judge_no)
                      .map((x, k) => (
                        <span key={x.judge_no}>
                          {k > 0 && ", "}
                          <button type="button" className="link-btn" onClick={() => onOpen(x.judge_no)}>
                            {x.name}
                          </button>
                          {x.reserve && "(예비)"}
                        </span>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Disclaimer />
    </div>
  );
}
