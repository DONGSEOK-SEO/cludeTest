"use client";
// 건축 설계공모 > 건축가 목록(스코어러 건축가 목록과 같은 칸): 가장 최근 입상 공모와 입상·당선·기간별 횟수.
// 이름을 누르면 건축가 상세 페이지로 간다. 횟수는 건축 설계공모 DB의 당선·입상 업체에서 센 값이다.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ArchitectListResult, ArchitectQuery } from "@/lib/competition-types";
import { errorText, getJson } from "./format";
import { ArchitectDisclaimer, JuryShell, architectHref, day, phaseText } from "./juryParts";

const SORTS: [ArchitectQuery["sort"], string][] = [
  ["recent", "최근 입상순"],
  ["count", "입상 많은 순"],
  ["win", "당선 많은 순"],
  ["m12", "최근 12개월 많은 순"],
];

type State = Omit<ArchitectQuery, "page"> & { page: number };
const fromUrl = (): State => {
  const p = new URLSearchParams(window.location.search);
  const sort = p.get("sort");
  return {
    q: p.get("q") ?? "",
    sort: sort === "count" || sort === "m12" || sort === "win" ? sort : "recent",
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

export default function ArchitectsApp({ authEnabled }: { authEnabled: boolean }) {
  // 조건은 주소(?q=&sort=&page=)에 두어 상세에서 뒤로 오면 같은 목록으로 돌아온다
  const [st, setSt] = useState<State | null>(null);
  const [q, setQ] = useState("");
  const [data, setData] = useState<ArchitectListResult | null>(null);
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
    getJson<ArchitectListResult>(`/api/architects?${p}`, c.signal)
      .then(setData, (e) => (e as Error).name !== "AbortError" && setError(e))
      .finally(() => setLoading(false));
    return () => c.abort();
  }, [st]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const page = st?.page ?? 1;

  return (
    <JuryShell authEnabled={authEnabled} active="architects">
      <ArchitectDisclaimer />
      <section className="panel filters" aria-label="검색 조건">
        <div className="filter-row">
          <input
            className="input"
            placeholder="사무소 이름"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && go({ q: q.trim() })}
            aria-label="사무소 이름 검색"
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

      <section className="panel" aria-label="건축가 목록">
        {Boolean(error) && <div className="notice error">{errorText(error)}</div>}
        <p className="small muted">{loading ? "불러오는 중…" : data ? `건축가(사무소) ${data.total.toLocaleString()}곳` : ""}</p>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>이름</th>
                <th>소재지</th>
                <th>진행상태</th>
                <th>공고일</th>
                <th>심사일</th>
                <th>최근 입상한 공모명</th>
                <th>지역</th>
                <th>공모방식</th>
                <th>사업범위</th>
                <th>카테고리</th>
                <th>입상</th>
                <th className="num">입상횟수</th>
                <th className="num">당선</th>
                <th className="num">12개월내</th>
                <th className="num">6개월내</th>
                <th className="num">3개월내</th>
                <th className="num">1개월내</th>
              </tr>
            </thead>
            <tbody>
              {(data?.rows ?? []).map((r) => (
                <tr key={r.key} className="main">
                  <td className="name">
                    <Link href={architectHref(r.key)}>{r.name}</Link>
                  </td>
                  <td className="nowrap small">{r.office_sido ?? ""}</td>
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
                  <td className="nowrap small">
                    <span className={`tag${r.last_win ? "" : " warn"}`}>{r.last_award ?? (r.last_win ? "당선" : "입상")}</span>
                  </td>
                  <td className="num">{r.prize}</td>
                  <td className="num">{r.win}</td>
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
