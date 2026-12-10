"use client";
// 건축 설계공모 화면. 건축HUB(국토교통부)·세움터 공공건축 설계공모와 나라장터 설계공모 공고를 모은 DB에서만 읽는다.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useState } from "react";
import {
  EAIS_LIST_URL,
  SOURCE_LABEL,
  PHASE_LABEL,
  STATUS_LABEL,
  type CompetitionDetail,
  type CompetitionQuery,
  type CompetitionItem,
  type CompetitionListResult,
  type JurorHistory,
} from "@/lib/competition-types";
import { downloadXlsx } from "./exportXlsx";
import { errorText, getJson, shortWon, won } from "./format";
import SiteNav, { CompetitionsSubNav } from "./SiteNav";

interface Filters {
  status: CompetitionQuery["status"];
  q: string;
  juror: string;
  winner: string;
  method: string;
  usage: string;
  sido: string;
  source: "" | "hub" | "eais" | "seoul" | "plus" | "g2b";
  from: string;
  to: string;
}

const EMPTY: Filters = { status: "", q: "", juror: "", winner: "", method: "", usage: "", sido: "", source: "", from: "", to: "" };
/** 진행 단계(예정·참가등록중·작품제출중·심사대기중·완료). 날짜가 없어 단계를 모르면 진행중/완료 */
const statusText = (d: Pick<CompetitionItem, "phase" | "status">) => (d.phase ? PHASE_LABEL[d.phase] : STATUS_LABEL[d.status]);
const num = (v: string | number | null) => (v == null || v === "" ? null : Number(v));
const day = (v: string | null) => (v ? v.slice(0, 10) : "");
const money = (v: string | number | null) => {
  const n = num(v);
  return n ? shortWon(n) : "";
};

export default function CompetitionsApp({ authEnabled }: { authEnabled: boolean }) {
  const router = useRouter();
  const [f, setF] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CompetitionListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [exporting, setExporting] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);

  useEffect(() => {
    const toLogin = () => router.push("/login");
    window.addEventListener("g2b:auth-required", toLogin);
    return () => window.removeEventListener("g2b:auth-required", toLogin);
  }, [router]);

  // 뒤로가기를 누르면 그 전 조회 조건으로 돌아가게 한다
  // 상세 페이지의 '더보기'처럼 주소에 조건(?usage=…&sido=…)이 있으면 그 조건으로 연다
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const init = { ...EMPTY };
    for (const k of ["q", "juror", "winner", "method", "usage", "sido"] as const) init[k] = (p.get(k) ?? "").slice(0, 100);
    const changed = JSON.stringify(init) !== JSON.stringify(EMPTY);
    if (changed) {
      setF(init);
      setApplied(init);
    }
    window.history.replaceState({ g2bComp: true, f: init, applied: init, page: 1 }, "");
  }, []);

  useEffect(() => {
    function onPop(e: PopStateEvent) {
      const s = e.state as { g2bComp?: boolean; f: Filters; applied: Filters; page: number } | null;
      if (!s?.g2bComp) return;
      setF(s.f);
      setApplied(s.applied);
      setPage(s.page);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const queryString = useCallback((x: Filters, pg: number, extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ page: String(pg), ...extra });
    for (const [k, v] of Object.entries(x)) if (String(v).trim()) p.set(k, String(v).trim());
    return p.toString();
  }, []);

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError(null);
    getJson<CompetitionListResult>(`/api/competitions?${queryString(applied, page)}`, c.signal)
      .then(setData, (e) => (e as Error).name !== "AbortError" && setError(e))
      .finally(() => setLoading(false));
    return () => c.abort();
  }, [applied, page, queryString]);

  function apply(patch: Partial<Filters> = {}) {
    const next = { ...f, ...patch };
    setF(next);
    setApplied(next);
    setPage(1);
    setOpenRow(null);
    window.history.pushState({ g2bComp: true, f: next, applied: next, page: 1 }, "");
  }

  function gotoPage(p: number) {
    setPage(p);
    setOpenRow(null);
    window.history.pushState({ g2bComp: true, f, applied, page: p }, "");
  }

  async function exportXlsx() {
    setExporting(true);
    try {
      const r = await getJson<{ rows: CompetitionItem[]; truncated: boolean; limit: number }>(
        `/api/competitions?${queryString(applied, 1, { export: "1" })}`,
      );
      await downloadXlsx(
        "architecture-design-competitions.xlsx",
        [
          { header: "출처", width: 9, value: (d: CompetitionItem) => SOURCE_LABEL[d.source] },
          { header: "공고번호", width: 16, value: (d) => d.pbp_no },
          { header: "공고일", width: 16, value: (d) => d.notice_at },
          { header: "상태", width: 9, value: (d) => statusText(d) },
          { header: "공모명", width: 50, value: (d) => d.title },
          { header: "발주기관", width: 24, value: (d) => d.org_name },
          { header: "공모방식", width: 8, value: (d) => d.method },
          { header: "주용도", width: 14, value: (d) => d.usage },
          { header: "건축행위", width: 8, value: (d) => d.arch_act },
          { header: "규모(㎡)", width: 10, value: (d) => num(d.scale_m2), format: "#,##0.00" },
          { header: "위치", width: 30, value: (d) => d.location },
          { header: "총사업비(원)", width: 16, value: (d) => num(d.total_cost) },
          { header: "예정공사비(원)", width: 16, value: (d) => num(d.construct_cost) },
          { header: "예정설계비(원)", width: 16, value: (d) => num(d.design_fee) },
          { header: "참가등록 마감", width: 16, value: (d) => d.reg_end },
          { header: "공모안 제출 마감", width: 16, value: (d) => d.submit_end },
          { header: "심사일", width: 11, value: (d) => d.review_date },
          { header: "당선작 발표", width: 16, value: (d) => d.announce_date },
          { header: "심사위원", width: 50, value: (d) => d.juror_names },
          { header: "당선 업체", width: 26, value: (d) => d.winner_company },
          { header: "원문", width: 40, value: (d) => d.url },
        ],
        r.rows,
        `건축 설계공모 · 출처: 건축HUB(국토교통부) 설계공모, 세움터 공공건축 설계공모, 나라장터 공고${
          r.truncated ? ` · 최근 ${r.limit.toLocaleString()}건만` : ""
        }`,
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
  const select = (key: "method" | "usage" | "sido", label: string, options: string[]) => (
    <select className="select" value={f[key]} onChange={(e) => apply({ [key]: e.target.value })} aria-label={label}>
      <option value="">{label} 전체</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <header className="brandbar">
        <div className="brandbar-inner">
          <div className="brand">
            <span className="logo">빌드톡</span>
            <span className="brand-divider" aria-hidden="true" />
            <h1>건축 설계공모</h1>
            <SiteNav active="competitions" />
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
        <CompetitionsSubNav active="competitions" />
        <p className="intro">
          공공 건축 설계공모를 건축HUB(국토교통부 건축서비스산업 정보체계), 세움터 공공건축 설계공모, 서울시 프로젝트 서울, 스코어러 플러스(발주처가 운영을 맡긴 공모), 나라장터에서 매일 모아 공모 정보·일정·심사위원·당선작을
          함께 보여 줍니다. 같은 공모는 한 번만 보입니다(건축HUB → 세움터 → 프로젝트 서울 → 스코어러 플러스 → 나라장터 순).
        </p>
        <div className="notice info">
          <b>데이터 수집 현황</b>{" "}
          {data
            ? data.lastCollect
              ? `마지막 수집 ${data.lastCollect.finished_at ?? "-"}${data.lastCollect.ok === false ? " (일부 실패)" : ""} · 조건에 맞는 공모 ${data.total.toLocaleString()}건`
              : "아직 수집 기록이 없습니다."
            : "불러오는 중…"}
        </div>

        <section className="panel filters" aria-label="검색 조건">
          <div className="filter-row">
            <span className="label">상태</span>
            {(
              [
                ["", "전체"],
                ["ongoing", "진행중"],
                ["register", PHASE_LABEL.register],
                ["submit", PHASE_LABEL.submit],
                ["review", PHASE_LABEL.review],
                ["done", "완료"],
              ] as const
            ).map(([v, label]) => (
              <button key={v} type="button" className={`btn seg${applied.status === v ? " on" : ""}`} onClick={() => apply({ status: v })}>
                {label}
              </button>
            ))}
            <span className="label" style={{ marginLeft: 12 }}>
              출처
            </span>
            {(
              [
                ["", "전체"],
                ["hub", "건축HUB"],
                ["eais", "세움터"],
                ["seoul", "프로젝트 서울"],
                ["plus", "스코어러 플러스"],
                ["g2b", "나라장터만"],
              ] as const
            ).map(([v, label]) => (
              <button key={v} type="button" className={`btn seg${applied.source === v ? " on" : ""}`} onClick={() => apply({ source: v })}>
                {label}
              </button>
            ))}
          </div>
          <div className="filter-row">
            <span className="label">조건</span>
            {select("method", "공모방식", data?.methods ?? [])}
            {select("usage", "주용도", data?.usages ?? [])}
            {select("sido", "지역", data?.sidos ?? [])}
            <span className="small muted">공고일</span>
            <input className="input" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="공고일 시작" />
            <span className="small muted">~</span>
            <input className="input" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="공고일 끝" />
          </div>
          <div className="filter-row">
            <span className="label">검색</span>
            <input
              className="input"
              style={{ flex: "1 1 220px" }}
              placeholder="공모명·발주기관"
              value={f.q}
              onChange={(e) => setF({ ...f, q: e.target.value })}
              onKeyDown={onEnter}
              aria-label="공모명·발주기관"
            />
            <input
              className="input"
              style={{ flex: "0 1 150px" }}
              placeholder="심사위원 이름"
              value={f.juror}
              onChange={(e) => setF({ ...f, juror: e.target.value })}
              onKeyDown={onEnter}
              aria-label="심사위원 이름"
            />
            <input
              className="input"
              style={{ flex: "0 1 180px" }}
              placeholder="당선·입상 업체/설계자"
              value={f.winner}
              onChange={(e) => setF({ ...f, winner: e.target.value })}
              onKeyDown={onEnter}
              aria-label="당선·입상 업체 또는 설계자"
            />
            <button type="button" className="btn primary" onClick={() => apply()}>
              조회
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setF(EMPTY);
                setApplied(EMPTY);
                setPage(1);
              }}
            >
              초기화
            </button>
            <button type="button" className="btn" onClick={exportXlsx} disabled={exporting || !data?.total}>
              {exporting ? "만드는 중…" : "엑셀 내려받기"}
            </button>
          </div>
        </section>

        {Boolean(error) && <div className="notice error">{errorText(error)}</div>}

        <section className="panel">
          <p className="small muted" style={{ margin: "0 0 10px" }}>
            {(data?.total ?? 0).toLocaleString()}건 · 공고일 최신순{loading && " · 불러오는 중…"}
          </p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th aria-label="펼치기" />
                  <th>공고일</th>
                  <th>상태</th>
                  <th>공모명</th>
                  <th>원문</th>
                  <th>발주기관</th>
                  <th>방식</th>
                  <th>주용도·규모</th>
                  <th className="num">예정설계비</th>
                  <th>참가등록 마감</th>
                  <th>제출 마감</th>
                  <th>심사일</th>
                  <th>심사위원</th>
                  <th>당선</th>
                </tr>
              </thead>
              <tbody>
                {(data?.rows ?? []).map((d) => {
                  const isOpen = openRow === d.id;
                  return (
                    <Fragment key={d.id}>
                      <tr className="main">
                        <td>
                          <button
                            type="button"
                            className="expander"
                            aria-expanded={isOpen}
                            aria-label={isOpen ? "상세 닫기" : "상세 보기"}
                            onClick={() => setOpenRow(isOpen ? null : d.id)}
                          >
                            {isOpen ? "▼" : "▶"}
                          </button>
                        </td>
                        <td className="nowrap">{day(d.notice_at)}</td>
                        <td className="nowrap">
                          <span className={`tag${(d.phase ?? d.status) === "done" ? " warn" : ""}`}>{statusText(d)}</span>
                        </td>
                        <td className="name">
                          <Link href={`/competitions/${d.id}`} title="공모 상세 페이지">
                            {d.title}
                          </Link>
                          {d.source !== "hub" && <span className="tag">{SOURCE_LABEL[d.source]}</span>}
                        </td>
                        <td className="nowrap">
                          <a href={d.url} target="_blank" rel="noreferrer">
                            {SOURCE_LABEL[d.source]}
                          </a>
                        </td>
                        <td className="org">{d.org_name}</td>
                        <td className="nowrap">{d.method}</td>
                        <td className="nowrap">
                          {d.usage}
                          {num(d.scale_m2) ? ` · ${Math.round(num(d.scale_m2)!).toLocaleString()}㎡` : ""}
                        </td>
                        <td className="num">{money(d.design_fee)}</td>
                        <td className="nowrap">{d.reg_end ?? ""}</td>
                        <td className="nowrap">{d.submit_end ?? ""}</td>
                        <td className="nowrap">{d.review_date ?? ""}</td>
                        <td className="org" title={d.juror_names ?? undefined}>
                          {d.juror_names ? shorten(d.juror_names, 3) : d.source === "g2b" ? <span className="small muted">공고문 확인</span> : ""}
                        </td>
                        <td className="winner">{d.winner_company ?? ""}</td>
                      </tr>
                      {isOpen && (
                        <tr className="expand">
                          <td />
                          <td colSpan={13}>
                            <DetailView id={d.id} onJuror={(name) => apply({ ...EMPTY, juror: name })} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {!loading && data && data.total === 0 && <div className="empty">조건에 맞는 설계공모가 없습니다.</div>}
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

          <div className="foot">
            <div>
              출처: 건축HUB(국토교통부 건축서비스산업 정보체계) &quot;건축 설계공모 공고 및 결과&quot;, 세움터(건축행정시스템) &quot;공공건축
              설계공모&quot;, 나라장터 입찰공고(공고명에 &quot;설계공모&quot;·&quot;제안공모&quot;가 들어간 것).
            </div>
            <div>
              건축HUB·세움터에는 공개 API가 없어 공개 화면의 정보를 매일 한 번 모읍니다. 기관 홈페이지에만 올린 공모나 민간 공모는 빠질 수 있으니, 정확한 내용은
              각 행의 원문에서 확인하세요.
            </div>
            <div>심사위원 &quot;심사 이력&quot;은 이 화면이 모은 공모 안에서만 셉니다.</div>
          </div>
        </section>
      </main>
    </>
  );
}

function shorten(names: string, n: number) {
  const list = names.split(", ");
  return list.length > n ? `${list.slice(0, n).join(", ")} 외 ${list.length - n}명` : names;
}

/** 펼친 행: 공모 정보·일정·심사위원·당선작 */
function DetailView({ id, onJuror }: { id: string; onJuror: (name: string) => void }) {
  const [d, setD] = useState<CompetitionDetail | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [history, setHistory] = useState<JurorHistory | null>(null);
  const [historyErr, setHistoryErr] = useState<unknown>(null);

  useEffect(() => {
    const c = new AbortController();
    getJson<CompetitionDetail>(`/api/competitions/detail?id=${id}`, c.signal).then(setD, (e) => (e as Error).name !== "AbortError" && setErr(e));
    return () => c.abort();
  }, [id]);

  async function showHistory(judgeNo: string) {
    setHistoryErr(null);
    try {
      setHistory(await getJson<JurorHistory>(`/api/competitions/juror?no=${encodeURIComponent(judgeNo)}`));
    } catch (e) {
      setHistoryErr(e);
    }
  }

  if (err) return <div className="notice error">{errorText(err)}</div>;
  if (!d) return <div className="small muted">불러오는 중…</div>;
  const it = d.item;
  return (
    <div style={{ display: "grid", gap: 14, padding: "6px 0" }}>
      <div>
        <Link href={`/competitions/${id}`} className="btn chip" style={{ textDecoration: "none" }}>
          상세 페이지 열기(심사위원·공모 분석) →
        </Link>
      </div>
      <dl className="detail-grid">
        <dt>공고번호</dt>
        <dd>
          {it.pbp_no} <span className="tag">{SOURCE_LABEL[it.source]}</span>
        </dd>
        {it.location && (
          <>
            <dt>위치</dt>
            <dd>{it.location}</dd>
          </>
        )}
        {(it.org_type || d.dept) && (
          <>
            <dt>발주기관</dt>
            <dd>
              {it.org_name}
              {d.dept && d.dept !== it.org_name ? ` (${d.dept})` : ""}
              {it.org_type && <span className="tag">{it.org_type}</span>}
            </dd>
          </>
        )}
        {(it.usage || it.arch_act) && (
          <>
            <dt>용도·행위·규모</dt>
            <dd>
              {[it.usage, it.arch_act, num(it.scale_m2) ? `${num(it.scale_m2)!.toLocaleString()}㎡` : ""].filter(Boolean).join(" · ")}
            </dd>
          </>
        )}
        <dt>금액</dt>
        <dd>
          {[
            num(it.total_cost) ? `총사업비 ${won(num(it.total_cost))}원` : "",
            num(it.construct_cost) ? `예정공사비 ${won(num(it.construct_cost))}원` : "",
            num(it.design_fee) ? `예정설계비 ${won(num(it.design_fee))}원` : "",
          ]
            .filter(Boolean)
            .join(" · ") || "-"}
        </dd>
      </dl>

      {d.schedule.length > 0 && (
        <div>
          <b className="small">일정</b>
          <ul className="files small" style={{ columns: 2, marginTop: 4 }}>
            {d.schedule.map((s) => (
              <li key={s.name}>
                {s.name}: {s.date}
              </li>
            ))}
          </ul>
        </div>
      )}

      {d.jurors.length > 0 && (
        <div>
          <b className="small">심사위원 ({d.jurors.length}명)</b>
          <div className="table-wrap" style={{ marginTop: 4 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>소속·직위</th>
                  <th>전문분야</th>
                  <th className="num">심사 이력</th>
                </tr>
              </thead>
              <tbody>
                {d.jurors.map((j) => (
                  <tr key={j.judge_no} className="main">
                    <td className="nowrap">
                      <a href={`/competitions/juries/${encodeURIComponent(j.judge_no)}`} title="심사위원 상세·관계 데이터">
                        {j.name}
                      </a>
                      {j.reserve && <span className="tag warn">예비</span>}
                    </td>
                    <td>{[j.org, j.position].filter(Boolean).join(" / ")}</td>
                    <td className="small">{j.fields.join(", ")}</td>
                    <td className="num">
                      <button type="button" className="link-btn" onClick={() => showHistory(j.judge_no)} title="이 심사위원이 심사한 공모 보기">
                        {j.history_count}건
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {Boolean(historyErr) && <div className="notice error">{errorText(historyErr)}</div>}
          {history && (
            <div className="notice info" style={{ marginTop: 8 }}>
              <b>
                {history.juror.name}
                {history.juror.org ? ` (${history.juror.org})` : ""} 심사 이력 {history.rows.length}건
              </b>{" "}
              <button type="button" className="link-btn" onClick={() => onJuror(history.juror.name)}>
                목록에서 보기
              </button>{" "}
              <button type="button" className="link-btn" onClick={() => setHistory(null)}>
                닫기
              </button>
              <ul className="files small" style={{ marginTop: 6 }}>
                {history.rows.map((r) => (
                  <li key={r.id}>
                    {day(r.notice_at)} · <a href={r.url} target="_blank" rel="noreferrer">{r.title}</a> · {r.org_name}
                    {r.reserve ? " · 예비" : ""}
                    {r.winner_company ? ` · 당선: ${r.winner_company}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {d.winners.length > 0 && (
        <div>
          <b className="small">당선·입상작</b>
          <div className="table-wrap" style={{ marginTop: 4 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>순위</th>
                  <th>대표업체</th>
                  <th>대표설계자</th>
                  <th>작품 설명</th>
                </tr>
              </thead>
              <tbody>
                {d.winners.map((w) => (
                  <tr key={w.rank_sn} className="main">
                    <td className="nowrap">{w.award ?? `${w.rank_sn}등`}</td>
                    <td className="winner">{w.company}</td>
                    <td className="nowrap">{w.designer}</td>
                    <td className="small">{w.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {d.purpose && (
        <details>
          <summary className="small">설계공모 목적·주안점</summary>
          <p className="small" style={{ whiteSpace: "pre-wrap", margin: "6px 0 0" }}>
            {d.purpose}
          </p>
        </details>
      )}
      {it.source === "g2b" && (
        <div className="small muted">
          나라장터 공고의 개요·일정·심사위원은 첨부된 공고문·지침서에서 자동으로 읽은 값입니다. 양식에 따라 빠지거나 틀릴 수 있으니 중요한 값은 원문 공고문에서 확인하세요(명단을 늦게 공개하는 공모는 비어 있을 수 있음).
        </div>
      )}
      {it.source === "eais" && (
        <div className="small muted">
          세움터 공공건축 설계공모 정보입니다. 세움터는 심사위원 이름만 공개해서, 소속은 첨부 공고문·지침서(조달청 대행 공모는 나라장터 심사 지침)에서 읽은 값이고 못 읽으면 비어 있습니다. 같은 이름은 한 사람으로 셀 수 있습니다.{" "}
          <a href={EAIS_LIST_URL} target="_blank" rel="noreferrer">
            세움터에서 보기
          </a>
          {it.link_url && (
            <>
              {" · "}
              <a href={it.link_url} target="_blank" rel="noreferrer">
                발주기관 공고 원문
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}
