"use client";
// 디딤돌 R&D 선정기업 화면. NTIS(국가R&D 과제검색) 수집 결과를 DB에서만 읽는다.
// 사업자등록번호 등 NTIS 매뉴얼이 대외 공개를 허용하지 않은 항목은 아예 받지도, 보여주지도 않는다.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ntisDetailUrl, type CollectRequestState, type DidimdolItem, type DidimdolListResult } from "@/lib/didimdol-types";
import { downloadXlsx } from "./exportXlsx";
import { errorText, getJson, won } from "./format";
import SiteNav from "./SiteNav";

interface Filters {
  year: string;
  track: string;
  q: string;
  sort: "year" | "funds";
}

const num = (v: string | number | null) => (v == null || v === "" ? null : Number(v));

export default function DidimdolApp({ authEnabled, isDev = false }: { authEnabled: boolean; isDev?: boolean }) {
  const router = useRouter();
  const [f, setF] = useState<Filters>({ year: "", track: "", q: "", sort: "year" });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DidimdolListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [exporting, setExporting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    const toLogin = () => router.push("/login");
    window.addEventListener("g2b:auth-required", toLogin);
    return () => window.removeEventListener("g2b:auth-required", toLogin);
  }, [router]);

  // 필터를 바꿀 때마다 브라우저 기록에 남겨서, 뒤로가기를 누르면 그 전 조회 조건으로 돌아가게 한다.
  useEffect(() => {
    window.history.replaceState({ g2bDidimdol: true, f, applied: f, page: 1 }, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onPop(e: PopStateEvent) {
      const s = e.state as { g2bDidimdol?: boolean; f: Filters; applied: Filters; page: number } | null;
      if (!s?.g2bDidimdol) return;
      setF(s.f);
      setApplied(s.applied);
      setPage(s.page);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const queryString = useCallback((x: Filters, pg: number, extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ page: String(pg), sort: x.sort, ...extra });
    const set = (k: string, v: string) => v && p.set(k, v);
    set("year", x.year);
    set("track", x.track);
    set("q", x.q.trim());
    return p.toString();
  }, []);

  useEffect(() => {
    const c = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    getJson<DidimdolListResult>(`/api/didimdol?${queryString(applied, page)}`, c.signal)
      .then(setData, (e) => (e as Error).name !== "AbortError" && setError(e))
      .finally(() => setLoading(false));
    return () => c.abort();
  }, [applied, page, queryString, reloadKey]);

  function apply(patch: Partial<Filters> = {}) {
    const next = { ...f, ...patch };
    setF(next);
    setApplied(next);
    setPage(1);
    window.history.pushState({ g2bDidimdol: true, f: next, applied: next, page: 1 }, "");
  }

  function gotoPage(p: number) {
    setPage(p);
    window.history.pushState({ g2bDidimdol: true, f, applied, page: p }, "");
  }

  async function exportXlsx() {
    setExporting(true);
    try {
      const r = await getJson<{ rows: DidimdolItem[]; truncated: boolean; limit: number }>(
        `/api/didimdol?${queryString(applied, 1, { export: "1" })}`,
      );
      await downloadXlsx(
        `didimdol-rnd-${applied.year || "all"}.xlsx`,
        [
          { header: "기준년도", width: 8, value: (d: DidimdolItem) => d.project_year },
          { header: "구분", width: 8, value: (d) => d.track },
          { header: "내역사업명(원문)", width: 40, value: (d) => d.bigproject_title },
          { header: "과제명", width: 50, value: (d) => d.title },
          { header: "선정기업(과제수행기관)", width: 26, value: (d) => d.company },
          { header: "연구책임자", width: 10, value: (d) => d.manager },
          { header: "사업부처", width: 14, value: (d) => d.ministry },
          { header: "전문기관", width: 18, value: (d) => d.manage_agency },
          { header: "연구기간", width: 22, value: (d) => (d.period_start ? `${d.period_start} ~ ${d.period_end ?? ""}` : "") },
          { header: "정부투자연구비(원)", width: 16, value: (d) => num(d.government_funds) },
          { header: "연구목표 요약", width: 50, value: (d) => d.teaser },
          { header: "NTIS 과제상세", width: 40, value: (d) => ntisDetailUrl(d.project_number) },
        ],
        r.rows,
        `디딤돌(창업성장기술개발사업) R&D 선정기업${applied.year ? ` · ${applied.year}년` : ""}${
          r.truncated ? ` · 최근 ${r.limit.toLocaleString()}건만` : ""
        } · 출처: NTIS 국가R&D 과제검색 서비스`,
      );
    } catch (e) {
      setError(e);
    } finally {
      setExporting(false);
    }
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const onEnter = (e: React.KeyboardEvent) => e.key === "Enter" && apply();

  return (
    <>
      <header className="brandbar">
        <div className="brandbar-inner">
          <div className="brand">
            <span className="logo">빌드톡</span>
            <span className="brand-divider" aria-hidden="true" />
            <h1>디딤돌 R&D 선정기업</h1>
            <SiteNav active="didimdol" />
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
        <p className="intro">
          중소기업 창업성장기술개발사업(디딤돌) 선정기업을 NTIS(국가과학기술지식정보서비스) 국가R&D 과제검색 서비스에서 모아 보여 줍니다.
          새로 등록된 과제는 수집할 때마다 더해집니다.
        </p>
        <div className="notice info">
          <b>데이터 수집 현황</b>{" "}
          {data?.lastCollect
            ? `마지막 수집 ${data.lastCollect.finished_at ?? "-"}${data.lastCollect.ok === false ? " (일부 실패)" : ""} · 현재 ${data.companyCount.toLocaleString()}개 기업, ${data.total.toLocaleString()}건`
            : "불러오는 중…"}
        </div>
        {isDev && <CollectPanel onDone={reload} />}

        <section className="panel filters" aria-label="검색 조건">
          <div className="filter-row">
            <span className="label">기준년도</span>
            <button type="button" className={`btn seg${applied.year === "" ? " on" : ""}`} onClick={() => apply({ year: "" })}>
              전체
            </button>
            {(data?.years ?? []).map((y) => (
              <button key={y} type="button" className={`btn seg${applied.year === String(y) ? " on" : ""}`} onClick={() => apply({ year: String(y) })}>
                {y}
              </button>
            ))}
          </div>
          {(data?.tracks.length ?? 0) > 1 && (
            <div className="filter-row">
              <span className="label">구분</span>
              <select className="select" value={applied.track} onChange={(e) => apply({ track: e.target.value })} aria-label="구분(첫걸음/도약)">
                <option value="">전체</option>
                {(data?.tracks ?? []).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="filter-row">
            <span className="label">검색</span>
            <input
              className="input"
              style={{ flex: "1 1 260px" }}
              placeholder="과제명·기업명·연구책임자"
              value={f.q}
              onChange={(e) => setF({ ...f, q: e.target.value })}
              onKeyDown={onEnter}
              aria-label="과제명·기업명·연구책임자"
            />
            <button type="button" className="btn primary" onClick={() => apply()}>
              조회
            </button>
            <button type="button" className="btn" onClick={exportXlsx} disabled={exporting || !data?.total}>
              {exporting ? "만드는 중…" : "엑셀 내려받기"}
            </button>
          </div>
        </section>

        {Boolean(error) && <div className="notice error">{errorText(error)}</div>}

        <section className="panel">
          <p className="small muted" style={{ margin: "0 0 10px" }}>
            {applied.year ? `${applied.year}년` : "전체 연도"}
            {applied.track ? ` · ${applied.track}` : ""}
            {loading && " · 불러오는 중…"}
          </p>
          <div className="cards">
            <div className="card">
              <div className="k">선정 과제 수</div>
              <div className="v">{(data?.total ?? 0).toLocaleString()}건</div>
            </div>
            <div className="card">
              <div className="k">선정기업 수</div>
              <div className="v">{(data?.companyCount ?? 0).toLocaleString()}곳</div>
            </div>
          </div>

          <div className="toolbar">
            <span className="small muted">정렬</span>
            <button type="button" className={`btn seg${applied.sort === "year" ? " on" : ""}`} onClick={() => apply({ sort: "year" })}>
              최신순
            </button>
            <button type="button" className={`btn seg${applied.sort === "funds" ? " on" : ""}`} onClick={() => apply({ sort: "funds" })}>
              지원금순
            </button>
          </div>

          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>연도</th>
                  <th>과제명</th>
                  <th>선정기업</th>
                  <th>연구책임자</th>
                  <th>사업부처</th>
                  <th className="num">정부투자연구비(원)</th>
                  <th>연구기간</th>
                  <th>원문</th>
                </tr>
              </thead>
              <tbody>
                {(data?.rows ?? []).map((d) => (
                  <tr key={d.id} className="main">
                    <td className="nowrap">{d.project_year}</td>
                    <td className="name" title={d.teaser ?? undefined}>
                      {d.title}
                    </td>
                    <td className="winner">{d.company}</td>
                    <td className="nowrap">{d.manager}</td>
                    <td className="org">{d.ministry}</td>
                    <td className="num">{won(num(d.government_funds))}</td>
                    <td className="nowrap">{d.period_start ? `${d.period_start} ~ ${d.period_end ?? ""}` : ""}</td>
                    <td className="nowrap">
                      <a href={ntisDetailUrl(d.project_number)} target="_blank" rel="noreferrer">
                        NTIS
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && data && data.total === 0 && <div className="empty">조건에 맞는 선정기업이 없습니다.</div>}
          </div>
          {pages > 1 && (
            <div className="pager">
              <button type="button" className="btn" disabled={page <= 1} onClick={() => gotoPage(page - 1)}>
                이전
              </button>
              <span className="small">
                {page.toLocaleString()} / {pages.toLocaleString()} 쪽
              </span>
              <button type="button" className="btn" disabled={page >= pages} onClick={() => gotoPage(page + 1)}>
                다음
              </button>
            </div>
          )}

          <section className="agg" aria-labelledby="d-agg">
            <h3 id="d-agg">기업별 집계 (선정 건수 많은 순 상위 100곳)</h3>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>선정기업</th>
                    <th className="num">선정 건수</th>
                    <th className="num">정부투자연구비 합계(원)</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.companies ?? []).map((c) => (
                    <tr key={c.company} className="main">
                      <td>{c.company}</td>
                      <td className="num">{c.n.toLocaleString()}</td>
                      <td className="num">{won(c.totalFunds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="foot">
            <div>출처: NTIS(국가과학기술지식정보서비스) 국가R&D 과제검색 서비스. 내역사업명에 &quot;디딤돌&quot;이 들어간 과제만 모았습니다.</div>
            <div>
              NTIS 오픈API의 대외 제공 허용 항목만 사용합니다(사업자등록번호 등은 받지 않음). 더 자세한 정보는 각 행의 &quot;NTIS&quot; 링크(원문,
              로그인 필요)에서 확인하세요.
            </div>
            <div>선정 직후에는 과제 등록·협약이 끝나기 전이라 NTIS에 아직 안 올라온 최근 차수가 있을 수 있습니다.</div>
          </div>
        </section>
      </main>
    </>
  );
}

const STATUS_TEXT: Record<CollectRequestState["status"], string> = {
  idle: "요청 없음",
  pending: "요청됨 · 수집 PC가 10분 안에 시작합니다(PC가 켜져 있어야 함)",
  running: "수집 중…",
  done: "완료",
  failed: "실패",
};

const kst = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }) : "-";

/** 개발자 전용 [수집] 버튼. NTIS IP 제한 때문에 실제 수집은 개발자 PC가 요청을 받아 처리한다 */
function CollectPanel({ onDone }: { onDone: () => void }) {
  const [s, setS] = useState<CollectRequestState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const active = s?.status === "pending" || s?.status === "running";

  useEffect(() => {
    let prev: CollectRequestState["status"] | undefined;
    let stop = false;
    async function poll() {
      try {
        const next = await getJson<CollectRequestState>("/api/didimdol/collect");
        if (stop) return;
        if ((prev === "pending" || prev === "running") && next.status === "done") onDone();
        prev = next.status;
        setS(next);
      } catch (e) {
        if (!stop) setErr(e);
      }
    }
    poll();
    const t = setInterval(poll, 15_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [onDone]);

  async function request() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/didimdol/collect", { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `요청 실패(${res.status})`);
      setS(body as CollectRequestState);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notice info" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
      <b>개발자 전용</b>
      <button type="button" className="btn primary" onClick={request} disabled={busy || active || !s}>
        {active ? "수집 대기·진행 중" : "수집"}
      </button>
      <span className="small">
        상태: {s ? STATUS_TEXT[s.status] : "불러오는 중…"}
        {s?.status === "pending" && ` (요청 ${kst(s.requestedAt)})`}
        {s?.status === "running" && ` (시작 ${kst(s.startedAt)})`}
        {s?.status === "failed" && s.error && ` · ${s.error}`}
        {s?.last && ` · 직전 수집 ${kst(s.last.finishedAt)} ${s.last.ok ? `${s.last.fetched.toLocaleString()}건` : "실패"}`}
      </span>
      {Boolean(err) && <span className="small">{errorText(err)}</span>}
    </div>
  );
}
