"use client";
// 건축 설계공모 > 심사위원 상세(스코어러 심사위원 상세처럼): 개요(핵심 지표) · 관계 분석(당선·입상 업체, 공동 위촉 위원) · 위촉 공모 분석 · 위촉된 공모.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { JurorCount, JurorDetail } from "@/lib/competition-types";
import { errorText, getJson } from "./format";
import { Disclaimer, JuryShell, day, jurorHref, phaseText } from "./juryParts";

/** 소속 이름으로 직군을 어림한다(꼬리표용) */
function roleOf(org: string | null) {
  if (!org) return null;
  if (/대학|학과|학부|교수/.test(org)) return "교수";
  if (/건축사|사무소|건축|아키텍|ARCH|architect/i.test(org)) return "건축가";
  if (/시청|도청|구청|군청|교육청|청$|공사|공단|시$|도$|군$|구$|부$|처$|원$/.test(org)) return "공공기관";
  return "기타";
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

const TABS = [
  ["overview", "개요"],
  ["relation", "관계 분석"],
  ["analysis", "위촉 공모 분석"],
  ["list", "위촉된 공모"],
] as const;

export default function JurorApp({ authEnabled, judgeNo }: { authEnabled: boolean; judgeNo: string }) {
  const [d, setD] = useState<JurorDetail | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [allCo, setAllCo] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    getJson<JurorDetail>(`/api/juries/detail?no=${encodeURIComponent(judgeNo)}`, c.signal).then(setD, (e) => (e as Error).name !== "AbortError" && setErr(e));
    return () => c.abort();
  }, [judgeNo]);

  const back = (
    <Link href="/competitions/juries" className="btn chip" style={{ textDecoration: "none" }}>
      ← 심사위원 목록
    </Link>
  );
  if (err || !d)
    return (
      <JuryShell authEnabled={authEnabled}>
        {back}
        {err ? <div className="notice error">{errorText(err)}</div> : <p className="small muted">불러오는 중…</p>}
      </JuryShell>
    );

  const { juror: j, stats: s } = d;
  const total = s.appoint + s.reserve;
  const topUsage = s.usages[0];
  const usageKnown = s.usages.reduce((a, b) => a + b.n, 0);
  const coShown = allCo ? d.coJurors : d.coJurors.slice(0, 30);
  const role = roleOf(j.org);
  const years: JurorCount[] = (() => {
    const m = new Map<string, number>();
    for (const r of d.rows) if (r.notice_at) m.set(r.notice_at.slice(0, 4), (m.get(r.notice_at.slice(0, 4)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, n]) => ({ key: `${key}년`, n }));
  })();

  return (
    <JuryShell authEnabled={authEnabled}>
      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <div>{back}</div>
        <section className="panel">
          <h2 style={{ margin: "0 0 4px" }}>
            {j.name} <span className="small muted">{j.org ?? "소속 미확인"}</span>
          </h2>
          <div className="small" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {s.sidos[0] && <span className="tag"># 주 활동 지역 {s.sidos[0].key}</span>}
            {role && <span className="tag"># {role}</span>}
            {j.fields.map((f) => (
              <span key={f} className="tag">
                # {f}
              </span>
            ))}
          </div>
          {(j.position || j.orgs.length > 1) && (
            <div className="small muted" style={{ marginTop: 4 }}>
              {[j.position, j.orgs.length > 1 ? `다른 소속 표기: ${j.orgs.slice(1).join(", ")}` : ""].filter(Boolean).join(" · ")}
            </div>
          )}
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

        <section className="panel" id="overview">
          <h3 style={{ margin: "0 0 8px" }}>심사위원 핵심 지표</h3>
          <div className="cards">
            <div className="card">
              <div className="k">총 위촉횟수 / 예비</div>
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
          <div className="small muted">위 지표는 이 화면에 모인 공모로 자동 계산한 참고값입니다. 아래 상세 자료와 함께 보세요.</div>
        </section>

        <section className="panel" id="relation">
          <details className="fold">
          <summary>
            <h3 style={{ margin: 0, display: "inline" }}>&apos;{j.name}&apos; 심사위원의 관계 데이터</h3>
          </summary>
          <div className="notice info small">
            이 위원이 위촉된 공모의 결과를 모은 통계입니다. 참석 여부, 표결·채점 같은 심사의 구체적 맥락은 반영하지 않으니, 정확한 심사 내용은 공개된 평가 자료를
            확인하세요.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
            <div>
              <b className="small">당선 건축가 (총 {d.winners.length}곳)</b>
              <CompanyList items={d.winners} empty="당선 업체 정보가 없습니다(결과 미공개 또는 수집 전)." />
            </div>
            <div>
              <b className="small">입상 건축가 (총 {d.prizes.length}곳)</b>
              <CompanyList items={d.prizes} empty="입상(2등 이하) 업체 정보가 없습니다. 입상 업체는 건축HUB 공모만 공개됩니다." />
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            <details className="fold sub">
            <summary><b className="small">공동 위촉 심사위원 (총 {d.coJurorTotal}명)</b></summary>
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
                        <Link href={jurorHref(c.judge_no)}>{c.name}</Link>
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
            </details>
          </div>
          </details>
        </section>

        <section className="panel" id="analysis">
          <h3 style={{ margin: "0 0 8px" }}>위촉된 공모 분석</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
            <div>
              <b className="small">지역</b>
              <Bars items={s.sidos} total={total} />
            </div>
            <div>
              <b className="small">주용도(카테고리)</b>
              <Bars items={s.usages} total={usageKnown} />
            </div>
            <div>
              <b className="small">공모방식</b>
              <Bars items={s.methods} total={s.methods.reduce((a, b) => a + b.n, 0)} />
            </div>
            <div>
              <b className="small">연도별 위촉</b>
              <Bars items={years} total={total} max={10} />
            </div>
          </div>
        </section>

        <section className="panel" id="list">
          <h3 style={{ margin: "0 0 8px" }}>심사위원으로 위촉된 공모전 (총 {d.rows.length}개)</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>공모명</th>
                  <th>위촉여부</th>
                  <th>진행상태</th>
                  <th>발주처</th>
                  <th>공고일</th>
                  <th>심사일</th>
                  <th>지역</th>
                  <th>당선</th>
                  <th>공모방식</th>
                  <th>사업범위</th>
                  <th>카테고리</th>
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
                    <td className="winner">{r.winner_company}</td>
                    <td className="nowrap">{r.method}</td>
                    <td className="nowrap">{r.arch_act ?? "-"}</td>
                    <td className="nowrap">{r.usage}</td>
                    <td className="small">
                      {r.jurors
                        .filter((x) => x.judge_no !== j.judge_no)
                        .map((x, k) => (
                          <span key={x.judge_no}>
                            {k > 0 && ", "}
                            <Link href={jurorHref(x.judge_no)}>{x.name}</Link>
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
    </JuryShell>
  );
}
