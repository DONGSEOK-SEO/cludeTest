"use client";
// 건축 설계공모 > 건축가 상세(스코어러 건축가 상세처럼): 개요(대표 건축사·주소, 핵심 지표) · 관계 분석(자주 심사한 위원, 함께 입상한 사무소)
// · 입상 공모 분석(연면적·㎡당 공사비 그래프) · 입상한 공모전(입상작 전체, 심사위원과 위촉 횟수, 연면적·설계비).
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ArchitectDetail, JurorCount } from "@/lib/competition-types";
import { errorText, getJson, shortWon } from "./format";
import { ArchitectDisclaimer, JuryShell, architectHref, day, jurorHref, phaseText } from "./juryParts";
import { RelationGraph, ScaleChart } from "./juryCharts";

function Bars({ items, total, max = 8 }: { items: JurorCount[]; total: number; max?: number }) {
  if (!items.length) return <div className="small muted">자료 없음</div>;
  const top = Math.max(1, ...items.slice(0, max).map((it) => it.n));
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

const TABS = [
  ["overview", "개요"],
  ["relation", "관계 분석"],
  ["analysis", "입상 공모 분석"],
  ["list", "입상한 공모전"],
] as const;

const m2 = (v: string | number | null) => (v == null || v === "" ? "-" : `${Math.round(Number(v)).toLocaleString()}㎡`);
const fee = (v: string | number | null) => (v == null || v === "" || !Number(v) ? "-" : shortWon(Number(v)));
/** 관계도 글자용 짧은 사무소 이름: (주)·주식회사·건축사사무소 떼기(전체 이름은 마우스를 올리면 보임) */
const firmShort = (v: string) => {
  const t = v.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, "").replace(/종합건축사사무소|건축사사무소/g, "").replace(/\s+/g, " ").trim();
  return t.length >= 2 ? t : v;
};
/** ㎡당 공사비(만원), 단위가 틀린 값(㎡당 30만 원 미만·3천만 원 초과)은 '-' */
const perM2 = (cost: string | number | null, area: string | number | null) => {
  const c = Number(cost), a = Number(area);
  if (!c || !a || a < 30) return "-";
  const v = c / a;
  return v < 300_000 || v > 30_000_000 ? "-" : `${(v / 10_000).toLocaleString("ko-KR", { maximumFractionDigits: 0 })}만원`;
};

export default function ArchitectApp({ authEnabled, akey }: { authEnabled: boolean; akey: string }) {
  const [d, setD] = useState<ArchitectDetail | null>(null);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    const c = new AbortController();
    getJson<ArchitectDetail>(`/api/architects/detail?key=${encodeURIComponent(akey)}`, c.signal).then(setD, (e) => (e as Error).name !== "AbortError" && setErr(e));
    return () => c.abort();
  }, [akey]);

  const back = (
    <Link href="/competitions/architects" className="btn chip" style={{ textDecoration: "none" }}>
      ← 건축가 목록
    </Link>
  );
  if (err || !d)
    return (
      <JuryShell authEnabled={authEnabled} active="architects">
        {back}
        {err ? <div className="notice error">{errorText(err)}</div> : <p className="small muted">불러오는 중… (처음 여는 사무소는 대한건축사협회 정보를 찾느라 몇 초 걸립니다)</p>}
      </JuryShell>
    );

  const { architect: a, office: o, stats: s } = d;
  const usageKnown = s.usages.reduce((x, y) => x + y.n, 0);
  const years: JurorCount[] = (() => {
    const m = new Map<string, number>();
    for (const r of d.rows) if (r.notice_at) m.set(r.notice_at.slice(0, 4), (m.get(r.notice_at.slice(0, 4)) ?? 0) + 1);
    return [...m.entries()].sort((x, y) => y[0].localeCompare(x[0])).map(([key, n]) => ({ key: `${key}년`, n }));
  })();

  return (
    <JuryShell authEnabled={authEnabled} active="architects">
      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <div>{back}</div>
        <section className="panel" id="overview">
          <h2 style={{ margin: "0 0 4px" }}>{a.name}</h2>
          <div className="small" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            {s.sidos[0] && <span className="tag"># 주 입상 지역 {s.sidos[0].key}</span>}
            {s.usages[0] && <span className="tag"># {s.usages[0].key}</span>}
          </div>
          <dl className="small" style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 16px", margin: 0 }}>
            <dt className="muted">대표자명</dt>
            <dd style={{ margin: 0 }}>{o?.status === "ok" ? o.ceo : "-"}</dd>
            <dt className="muted">사업장 주소</dt>
            <dd style={{ margin: 0 }}>{o?.status === "ok" ? o.address : "-"}</dd>
            {o?.status === "ok" && o.tel && (
              <>
                <dt className="muted">전화</dt>
                <dd style={{ margin: 0 }}>{o.tel}</dd>
              </>
            )}
            {o?.status === "ok" && o.office && o.office.replace(/\s/g, "") !== a.name.replace(/\s/g, "") && (
              <>
                <dt className="muted">협회 등록 이름</dt>
                <dd style={{ margin: 0 }}>{o.office}</dd>
              </>
            )}
            {a.designers.length > 0 && (
              <>
                <dt className="muted">대표설계자(공모 결과)</dt>
                <dd style={{ margin: 0 }}>{a.designers.join(", ")}</dd>
              </>
            )}
            {a.names.length > 1 && (
              <>
                <dt className="muted">다른 이름 표기</dt>
                <dd style={{ margin: 0 }}>{a.names.slice(1).join(", ")}</dd>
              </>
            )}
          </dl>
          <div className="small muted" style={{ marginTop: 6 }}>
            {!o || o.status === "error"
              ? "대한건축사협회 정보를 아직 찾지 못했습니다(조회 실패, 나중에 다시 찾습니다)."
              : o.status === "none"
                ? "대한건축사협회 건축사검색에서 같은 이름의 사무소를 찾지 못했습니다(폐업·이름 변경·협회 미등록일 수 있음)."
                : o.status === "ambiguous"
                  ? "같은 이름의 사무소가 여러 곳이라 하나로 고르지 못했습니다. 아래 후보 중 하나입니다."
                  : `대한건축사협회 건축사검색 기준 (${day(o.checked_at)} 확인)`}
          </div>
          {o?.status === "ambiguous" && o.candidates.length > 0 && (
            <ul className="files small" style={{ margin: "4px 0 0" }}>
              {o.candidates.map((c) => (
                <li key={`${c.ceo}|${c.address}`}>
                  {c.office} · {c.ceo} · {c.address}
                </li>
              ))}
            </ul>
          )}
          {d.linkedJurors.length > 0 && (
            <div className="small" style={{ marginTop: 8 }}>
              <b>연결된 심사위원 (총 {d.linkedJurors.length}명)</b>{" "}
              {d.linkedJurors.map((j, k) => (
                <span key={j.judge_no}>
                  {k > 0 && ", "}
                  <Link href={jurorHref(j.judge_no)}>{j.name}</Link> {j.appoint}/{j.reserve}
                </span>
              ))}
            </div>
          )}
          <div className="cards" style={{ marginTop: 12 }}>
            <div className="card">
              <div className="k">입상 / 당선</div>
              <div className="v">
                {s.prize} / {s.win}
              </div>
            </div>
            <div className="card">
              <div className="k">지역 다양성</div>
              <div className="v">{s.sidos.length}개 시도</div>
              <div className="small muted">{s.sidos[0] ? `${s.sidos[0].key} ${Math.round((s.sidos[0].n / s.prize) * 100)}%` : ""}</div>
            </div>
            <div className="card">
              <div className="k">분야 집중도</div>
              <div className="v">{s.usages[0] && usageKnown ? `${Math.round((s.usages[0].n / usageKnown) * 100)}%` : "-"}</div>
              <div className="small muted">{s.usages[0] ? `가장 많은 주용도: ${s.usages[0].key}` : ""}</div>
            </div>
            <div className="card">
              <div className="k">함께 입상한 사무소</div>
              <div className="v">{d.coFirms.length}곳</div>
            </div>
          </div>
        </section>

        <nav className="jury-tabs" aria-label="구역 바로가기">
          {TABS.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              // 접힌 구역(관계 분석)으로 갈 때는 펼쳐서 보여 준다
              onClick={() => {
                const el = document.querySelector<HTMLDetailsElement>(`#${id} > details.fold`);
                if (el) el.open = true;
              }}
            >
              {label}
            </a>
          ))}
        </nav>

        <section className="panel" id="relation">
          <details className="fold" open>
          <summary>
            <h3 style={{ margin: 0, display: "inline" }}>&apos;{a.name}&apos; 건축가의 관계 데이터</h3>
          </summary>
          <div className="notice info small">
            이 사무소가 입상한 공모의 심사위원과 함께 입상한 사무소를 모은 통계입니다(예비 위원 제외). 표결·채점 같은 심사의 구체적 맥락은 반영하지 않습니다.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))", gap: 16 }}>
            <div>
              <b className="small">입상 공모를 심사한 위원 관계도 (총 {d.jurorLinks.length}명)</b>
              <RelationGraph
                center={firmShort(a.name)}
                nodes={d.jurorLinks.map((j) => ({ id: j.judge_no, name: j.name, sub: [j.org, j.win ? `그중 당선 ${j.win}회` : ""].filter(Boolean).join(" · "), n: j.n, href: jurorHref(j.judge_no) }))}
                unit="입상 때 심사"
                label={`${a.name}이(가) 입상한 공모를 심사한 위원 관계도`}
                note={`가운데가 이 사무소, 둘레가 이 사무소가 입상한 공모를 심사한 위원입니다(많이 심사한 ${Math.min(14, d.jurorLinks.length)}명). 원 안 숫자와 선 굵기가 입상 때 심사한 횟수입니다. 이름을 누르면 그 위원 화면으로 갑니다.`}
              />
            </div>
            <div>
              <b className="small">같은 공모에서 함께 입상한 사무소 관계도 (총 {d.coFirms.length}곳)</b>
              {d.coFirms.length ? (
                <RelationGraph
                  center={firmShort(a.name)}
                  nodes={d.coFirms.map((c) => ({ id: c.key, name: firmShort(c.name), sub: c.name, n: c.n, href: architectHref(c.key) }))}
                  unit="함께 입상"
                  label={`${a.name}과(와) 함께 입상한 사무소 관계도`}
                  note={`가운데가 이 사무소, 둘레가 같은 공모에서 함께 입상한 사무소입니다(많이 함께한 ${Math.min(14, d.coFirms.length)}곳). 원 안 숫자와 선 굵기가 함께 입상한 횟수입니다.`}
                />
              ) : (
                <div className="small muted">함께 입상한 사무소 정보가 없습니다(2등 이하 입상은 건축HUB 공모만 공개).</div>
              )}
            </div>
          </div>
          <details className="fold" style={{ marginTop: 12 }}>
            <summary className="small">관계 데이터 표로 보기</summary>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))", gap: 16 }}>
            <div>
              <b className="small">입상 공모를 심사한 위원 (총 {d.jurorLinks.length}명)</b>
              <div className="table-wrap" style={{ marginTop: 4 }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>이름</th>
                      <th>소속</th>
                      <th className="num">입상 때 심사</th>
                      <th className="num">그중 당선</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.jurorLinks.map((j) => (
                      <tr key={j.judge_no} className="main">
                        <td className="nowrap">
                          <Link href={jurorHref(j.judge_no)}>{j.name}</Link>
                        </td>
                        <td className="org">{j.org}</td>
                        <td className="num">{j.n}회</td>
                        <td className="num">{j.win}회</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <b className="small">같은 공모에서 함께 입상한 사무소 (총 {d.coFirms.length}곳)</b>
              {d.coFirms.length ? (
                <ul className="files small" style={{ columns: 2, margin: "4px 0 0" }}>
                  {d.coFirms.slice(0, 60).map((c) => (
                    <li key={c.key}>
                      <Link href={architectHref(c.key)}>{c.name}</Link>
                      {c.n > 1 && <b> · {c.n}회</b>}
                    </li>
                  ))}
                  {d.coFirms.length > 60 && <li className="muted">외 {d.coFirms.length - 60}곳</li>}
                </ul>
              ) : (
                <div className="small muted">함께 입상한 사무소 정보가 없습니다(2등 이하 입상은 건축HUB 공모만 공개).</div>
              )}
            </div>
          </div>
          </details>
          </details>
        </section>

        <section className="panel" id="analysis">
          <h3 style={{ margin: "0 0 8px" }}>입상한 공모전 분석</h3>
          <b className="small">입상 공모 규모: 연면적과 ㎡당 공사비</b>
          <ScaleChart rows={d.rows} scaleRef={d.scaleRef} kind="입상" listName="입상한 공모전" />
          <div style={{ height: 12 }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
            <div>
              <b className="small">지역</b>
              <Bars items={s.sidos} total={s.prize} />
            </div>
            <div>
              <b className="small">주용도(카테고리)</b>
              <Bars items={s.usages} total={usageKnown} />
            </div>
            <div>
              <b className="small">공모방식</b>
              <Bars items={s.methods} total={s.methods.reduce((x, y) => x + y.n, 0)} />
            </div>
            <div>
              <b className="small">사업범위</b>
              <Bars items={s.acts} total={s.acts.reduce((x, y) => x + y.n, 0)} />
            </div>
            <div>
              <b className="small">연도별 입상</b>
              <Bars items={years} total={s.prize} max={10} />
            </div>
          </div>
        </section>

        <section className="panel" id="list">
          <h3 style={{ margin: "0 0 8px" }}>입상한 공모전 (총 {d.rows.length}개)</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>공모명</th>
                  <th>입상결과</th>
                  <th>심사위원 (총 위촉 / 예비)</th>
                  <th>발주처</th>
                  <th>공고일</th>
                  <th>진행상태</th>
                  <th>지역</th>
                  <th>입상작</th>
                  <th>공모방식</th>
                  <th>사업범위</th>
                  <th>카테고리</th>
                  <th className="num">연면적</th>
                  <th className="num">㎡당 공사비</th>
                  <th className="num">설계비</th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => (
                  <tr key={r.id} className="main">
                    <td className="name">
                      <Link href={`/competitions/${r.id}`} title="공모 상세 페이지">
                        {r.title}
                      </Link>{" "}
                      <a href={r.url} target="_blank" rel="noreferrer" className="small muted" title="원문 공고">
                        원문
                      </a>
                    </td>
                    <td className="nowrap">
                      <span className={`tag${r.is_winner ? "" : " warn"}`}>{r.is_winner ? "당선" : "입상"}</span>
                      {r.award && <div className="small muted">{r.award}</div>}
                    </td>
                    <td className="small">
                      {r.jurors.map((x, k) => (
                        <span key={x.judge_no}>
                          {k > 0 && ", "}
                          <Link href={jurorHref(x.judge_no)}>{x.name}</Link>
                          <span className="muted">
                            {" "}
                            {x.appoint}/{x.reserves}
                          </span>
                          {x.reserve && "(예비)"}
                        </span>
                      ))}
                    </td>
                    <td className="org">{r.org_name}</td>
                    <td className="nowrap">{day(r.notice_at)}</td>
                    <td className="nowrap">{phaseText(r.phase, r.status)}</td>
                    <td className="nowrap">{r.sido}</td>
                    <td className="small" style={{ minWidth: 220 }}>
                      {r.prizes.filter((p) => p.company && p.company !== "null").map((p, k) => (
                        <div key={k}>
                          <span className="muted">{p.award ?? `${p.rank_sn}등`}</span>{" "}
                          {p.key && p.key !== a.key ? <Link href={architectHref(p.key)}>{p.company}</Link> : <b>{p.company}</b>}
                        </div>
                      ))}
                    </td>
                    <td className="nowrap">{r.method}</td>
                    <td className="nowrap">{r.arch_act ?? "-"}</td>
                    <td className="nowrap">{r.usage}</td>
                    <td className="num">{m2(r.scale_m2)}</td>
                    <td className="num">{perM2(r.construct_cost, r.scale_m2)}</td>
                    <td className="num">{fee(r.design_fee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <ArchitectDisclaimer />
      </div>
    </JuryShell>
  );
}
