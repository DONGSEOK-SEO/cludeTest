"use client";
// 건축 설계공모 > 심사위원 목록(스코어러 심사위원 목록과 같은 칸): 위촉·예비·기간별 횟수와 가장 최근 위촉 공모.
// 이름을 누르면 심사위원 상세 페이지로 간다. 모두 건축 설계공모 DB(건축HUB·세움터·프로젝트 서울·스코어러 플러스·나라장터)에서 센 값이다.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { JurorListResult, JurorQuery } from "@/lib/competition-types";
import { errorText, getJson } from "./format";
import { Disclaimer, JuryShell, day, jurorHref, phaseText } from "./juryParts";

const SORTS: [JurorQuery["sort"], string][] = [
  ["recent", "최근 위촉순"],
  ["count", "위촉 많은 순"],
  ["m12", "최근 12개월 많은 순"],
];

type State = Omit<JurorQuery, "page"> & { page: number };
const fromUrl = (): State => {
  const p = new URLSearchParams(window.location.search);
  const sort = p.get("sort");
  return {
    q: p.get("q") ?? "",
    sort: sort === "count" || sort === "m12" ? sort : "recent",
    page: Math.max(1, Number(p.get("page")) || 1),
  };
};
const toQuery = (s: State) => {
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  if (s.sort !== "recent") p.set("sort", s.sort);
  if (s.page > 1) p.set("page", String(s.page));
  return p.toString();
};

export default function JuriesApp({ authEnabled }: { authEnabled: boolean }) {
  // 조건은 주소(?q=&sort=&page=)에 두어 상세에서 뒤로 오면 같은 목록으로 돌아온다
  const [st, setSt] = useState<State | null>(null);
  const [q, setQ] = useState("");
  const [data, setData] = useState<JurorListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const read = () => {
      const s = fromUrl();
      setSt(s);
      setQ(s.q);
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  function go(patch: Partial<State>) {
    const next: State = { ...(st ?? { q: "", sort: "recent", page: 1 }), page: 1, ...patch };
    setSt(next);
    const qs = toQuery(next);
    window.history.pushState(null, "", qs ? `?${qs}` : window.location.pathname);
    window.scrollTo({ top: 0 });
  }

  useEffect(() => {
    if (!st) return;
    const c = new AbortController();
    /* eslint-disable react-hooks/set-state-in-effect */
    setLoading(true);
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    const p = new URLSearchParams({ page: String(st.page), sort: st.sort, ...(st.q ? { q: st.q } : {}) });
    getJson<JurorListResult>(`/api/juries?${p}`, c.signal)
      .then(setData, (e) => (e as Error).name !== "AbortError" && setError(e))
      .finally(() => setLoading(false));
    return () => c.abort();
  }, [st]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const page = st?.page ?? 1;

  return (
    <JuryShell authEnabled={authEnabled}>
      <Disclaimer />
      <section className="panel filters" aria-label="검색 조건">
        <div className="filter-row">
          <input
            className="input"
            placeholder="이름·소속"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && go({ q: q.trim() })}
            aria-label="이름·소속 검색"
          />
          <button type="button" className="btn primary" onClick={() => go({ q: q.trim() })}>
            검색
          </button>
          <span className="label" style={{ marginLeft: 12 }}>
            정렬
          </span>
          {SORTS.map(([v, label]) => (
            <button key={v} type="button" className={`btn seg${st?.sort === v ? " on" : ""}`} onClick={() => go({ sort: v })}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="panel" aria-label="심사위원 목록">
        {Boolean(error) && <div className="notice error">{errorText(error)}</div>}
        <p className="small muted">{loading ? "불러오는 중…" : data ? `심사위원 ${data.total.toLocaleString()}명` : ""}</p>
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
                <th>카테고리</th>
                <th className="num">위촉횟수</th>
                <th className="num">예비횟수</th>
                <th className="num">12개월내</th>
                <th className="num">6개월내</th>
                <th className="num">3개월내</th>
                <th className="num">1개월내</th>
              </tr>
            </thead>
            <tbody>
              {(data?.rows ?? []).map((r) => (
                <tr key={r.judge_no} className="main">
                  <td className="nowrap">
                    <Link href={jurorHref(r.judge_no)}>{r.name}</Link>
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
            <button type="button" className="btn" disabled={page <= 1} onClick={() => go({ page: page - 1 })}>
              이전
            </button>
            <span className="small">
              {page.toLocaleString()} / {pages.toLocaleString()} 쪽
            </span>
            <button type="button" className="btn" disabled={page >= pages} onClick={() => go({ page: page + 1 })}>
              다음
            </button>
          </div>
        )}
      </section>
    </JuryShell>
  );
}
