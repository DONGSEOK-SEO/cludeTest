"use client";
// 건축 설계공모 > 공모 상세(스코어러 공모 상세처럼): 머리글(상태·공모명·방식·주용도) · 일정/개요/링크/관련 파일 · 심사위원/발주처/당선작
// · 심사위원 분석(지표 비교·동일 권역/분야 위촉·소재지·유형) · 공모 분석(준비 기간·분기별 발주·같은 분야/지역 공모·규모와 비용 비교)
import Link from "next/link";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  EAIS_LIST_URL,
  SOURCE_LABEL,
  type CompetitionDetail,
  type CompetitionInsight,
  type InsightJuror,
  type InsightRecent,
  type JurorCount,
} from "@/lib/competition-types";
import { errorText, getJson, shortWon, won } from "./format";
import { JuryShell, architectHref, jurorHref, phaseText, roleOf } from "./juryParts";
import { JuryMetricChart, ShareBars, type MetricGroup, type MetricJuror } from "./juryCharts";

const num = (v: string | number | null | undefined) => (v == null || v === "" ? null : Number(v));
const day10 = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");
/** "제주특별자치도" → "제주", "경상북도" → "경북" (그래프 이름표용) */
const sidoShort = (v: string | null) => {
  if (!v) return "-";
  const m: Record<string, string> = { 충청북도: "충북", 충청남도: "충남", 전라북도: "전북", 전북특별자치도: "전북", 전라남도: "전남", 경상북도: "경북", 경상남도: "경남" };
  return m[v] ?? v.replace(/특별자치시|특별자치도|특별시|광역시|도$/, "");
};
const m2 = (v: number | null) => (v == null ? "-" : `${Math.round(v).toLocaleString("ko-KR")}㎡`);
const fullWon = (v: number | null) => (v ? `${shortWon(v).replace(" 원", "").replace("원", "")} 원 (${won(Math.round(v))}원)` : null);
const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

const TABS = [
  ["overview", "개요"],
  ["jury", "심사위원 분석"],
  ["analysis", "공모 분석"],
] as const;

/** 한 줄 막대(값/최댓값) */
function Bar({ value, max, color = "var(--brand)", label }: { value: number | null; max: number; color?: string; label?: string }) {
  const w = value != null && max > 0 ? Math.max(2, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span className="cbar" title={label}>
      <span style={{ width: `${w}%`, background: color }} />
    </span>
  );
}

/** 분기별 막대(세로) */
function Columns({ items, k, label }: { items: CompetitionInsight["quarters"]; k: "usage" | "sido"; label: string }) {
  const max = Math.max(1, ...items.map((x) => x[k]));
  return (
    <div>
      <div className="ccols" role="img" aria-label={`${label} 분기별 발주 건수`}>
        {items.map((x, i) => (
          <div key={x.q} className="ccol">
            <span className="small">{x[k]}</span>
            <span className="ccol-bar" style={{ height: `${(x[k] / max) * 100}%`, opacity: i === items.length - 1 ? 1 : 0.55 }} />
            <span className="small muted nowrap">{x.q}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Counts({ items, total }: { items: JurorCount[]; total: number }) {
  if (!items.length) return <div className="small muted">자료 없음</div>;
  return (
    <ul className="clist">
      {items.map((it) => (
        <li key={it.key}>
          <span className="nowrap">{it.key}</span>
          <Bar value={it.n} max={total} />
          <span className="num small">
            {it.n}명 ({pctOf(it.n, total)}%)
          </span>
        </li>
      ))}
    </ul>
  );
}

function RecentList({ rows, empty }: { rows: InsightRecent[]; empty: string }) {
  if (!rows.length) return <div className="small muted">{empty}</div>;
  return (
    <ul className="crecent">
      {rows.map((r) => (
        <li key={r.id}>
          <span className="small muted nowrap">{day10(r.notice_at)}</span>
          <span className="tag">{phaseText(r.phase, r.status)}</span>
          <Link href={`/competitions/${r.id}`} className="name">
            {r.title}
          </Link>
          <span className="small muted">
            {[r.org_name, r.usage].filter(Boolean).join(" | ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function CompetitionApp({ authEnabled, id }: { authEnabled: boolean; id: string }) {
  const [d, setD] = useState<CompetitionDetail | null>(null);
  const [ins, setIns] = useState<CompetitionInsight | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [insErr, setInsErr] = useState<unknown>(null);

  useEffect(() => {
    const c = new AbortController();
    getJson<CompetitionDetail>(`/api/competitions/detail?id=${encodeURIComponent(id)}`, c.signal).then(setD, (e) => (e as Error).name !== "AbortError" && setErr(e));
    getJson<CompetitionInsight>(`/api/competitions/insight?id=${encodeURIComponent(id)}`, c.signal).then(setIns, (e) => (e as Error).name !== "AbortError" && setInsErr(e));
    return () => c.abort();
  }, [id]);

  const back = (
    <Link href="/competitions" className="btn chip" style={{ textDecoration: "none" }}>
      ← 설계공모 목록
    </Link>
  );
  if (err || !d)
    return (
      <JuryShell authEnabled={authEnabled} active="competitions">
        {back}
        {err ? <div className="notice error">{errorText(err)}</div> : <p className="small muted">불러오는 중…</p>}
      </JuryShell>
    );

  const it = d.item;
  const phase = phaseText(it.phase, it.status);
  const done = (it.phase ?? it.status) === "done";
  const scale = num(it.scale_m2);
  const fee = num(it.design_fee);
  const cost = num(it.construct_cost);
  const total = num(it.total_cost);
  const mainJurors = d.jurors.filter((j) => !j.reserve);
  const stat = new Map((ins?.jurors ?? []).map((s) => [s.judge_no, s]));
  const firms = new Map((ins?.winners ?? []).map((w) => [w.rank_sn, w.firms]));
  const mapUrl = it.location ? `https://map.kakao.com/?q=${encodeURIComponent(it.location)}` : null;

  // 일정: 수집한 칸 + 건축HUB 세부 일정(겹치는 이름은 한 번만)
  const sched: [string, string][] = [];
  const add = (k: string, v: string | null | undefined) => v && sched.push([k, v]);
  add("공고일", it.notice_at);
  add("참가등록 시작", d.extra.regStart);
  add("참가등록 마감", it.reg_end);
  add("참가등록 방식", d.extra.regWay);
  add(it.source === "g2b" ? "제출(입찰) 마감" : "작품 제출 마감", it.submit_end);
  add("작품 접수 방식", d.extra.submitWay);
  add("심사일", it.review_date);
  add("당선작 발표", it.announce_date);
  for (const s of d.schedule) if (!sched.some(([k]) => k === s.name)) sched.push([s.name, s.date]);

  return (
    <JuryShell authEnabled={authEnabled} active="competitions">
      <div className="cdetail">
        <div>{back}</div>

        <section className="panel chead">
          <span className={`tag big${done ? " warn" : ""}`}>{phase}</span>
          <h2>{it.title}</h2>
          <div className="small muted chead-sub">
            {[it.method ? `${it.method} 공모` : null, it.usage, it.arch_act].filter(Boolean).join("  |  ")}
            <span className="tag">{SOURCE_LABEL[it.source]}</span>
            <span>공고번호 {it.pbp_no}</span>
          </div>
          <div className="chead-actions">
            <a className="btn primary" href={it.url} target="_blank" rel="noreferrer">
              원문 공고 보기
            </a>
            {it.link_url && it.link_url !== it.url && (
              <a className="btn" href={it.link_url} target="_blank" rel="noreferrer">
                발주기관 공고
              </a>
            )}
          </div>
        </section>

        <nav className="jury-tabs" aria-label="구역 바로가기">
          {TABS.map(([k, label]) => (
            <a key={k} href={`#${k}`}>
              {label}
            </a>
          ))}
        </nav>

        <div className="ctwo" id="overview">
          <div className="ccol-main">
            <section className="panel">
              <h3>일정</h3>
              <dl className="detail-grid">
                {sched.map(([k, v]) => (
                  <Pair key={k} k={k}>
                    {v}
                  </Pair>
                ))}
                {!sched.length && <dd className="small muted">일정 정보가 없습니다.</dd>}
              </dl>
            </section>

            <section className="panel">
              <h3>개요</h3>
              <dl className="detail-grid">
                <Pair k="공모방식">{it.method}</Pair>
                <Pair k="사업범위">{it.arch_act}</Pair>
                <Pair k="용도">{it.usage}</Pair>
                <Pair k="위치">
                  {it.location && (
                    <>
                      {it.location}{" "}
                      {mapUrl && (
                        <a href={mapUrl} target="_blank" rel="noreferrer" className="small">
                          지도보기
                        </a>
                      )}
                    </>
                  )}
                </Pair>
                <Pair k="연면적">{scale ? m2(scale) : null}</Pair>
                <Pair k="대지면적">{d.extra.siteArea ? m2(Number(d.extra.siteArea)) : null}</Pair>
                <Pair k="참가자격">{d.extra.qualify}</Pair>
                <Pair k="설계비">{fullWon(fee)}</Pair>
                <Pair k="공사비">{fullWon(cost)}</Pair>
                <Pair k="총사업비">{fullWon(total)}</Pair>
                {scale && fee ? <Pair k="㎡당 설계비">{`${won(Math.round(fee / scale))}원`}</Pair> : null}
              </dl>
              {d.purpose && (
                <details style={{ marginTop: 10 }}>
                  <summary className="small">설계공모 목적·주안점</summary>
                  <p className="small" style={{ whiteSpace: "pre-wrap", margin: "6px 0 0" }}>
                    {d.purpose}
                  </p>
                </details>
              )}
            </section>

            <section className="panel">
              <h3>링크</h3>
              <ul className="files small">
                <li>
                  <a href={it.url} target="_blank" rel="noreferrer">
                    {SOURCE_LABEL[it.source]} 공고 원문
                  </a>
                </li>
                {it.link_url && it.link_url !== it.url && (
                  <li>
                    <a href={it.link_url} target="_blank" rel="noreferrer">
                      공모요강 웹사이트(발주기관)
                    </a>
                  </li>
                )}
                {it.source === "eais" && it.url !== EAIS_LIST_URL && (
                  <li>
                    <a href={EAIS_LIST_URL} target="_blank" rel="noreferrer">
                      세움터 공공건축 설계공모 목록
                    </a>
                  </li>
                )}
              </ul>
              {(ins?.files.length ?? 0) > 0 && (
                <>
                  <h4 className="small" style={{ margin: "12px 0 4px" }}>
                    관련 파일
                  </h4>
                  <ul className="files small">
                    {ins!.files.map((f) => (
                      <li key={f.url}>
                        <a href={f.url} target="_blank" rel="noreferrer">
                          {f.name}
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>

          <div className="ccol-side">
            <section className="panel">
              <h3>
                심사위원 <span className="small muted">(총 {mainJurors.length}명{d.jurors.length > mainJurors.length ? ` · 예비 ${d.jurors.length - mainJurors.length}명` : ""})</span>
              </h3>
              {d.jurors.length ? (
                <div className="jcards">
                  {d.jurors.map((j) => {
                    const s = stat.get(j.judge_no);
                    return (
                      <Link key={j.judge_no} href={jurorHref(j.judge_no)} className={`jcard${j.reserve ? " reserve" : ""}`}>
                        <span className="jname">
                          {j.name}
                          <span className="jcount" title="위촉 / 예비 (이 화면에 모인 공모 기준)">
                            {s ? `${s.appoint}/${s.reserve}` : j.history_count}
                          </span>
                          {j.reserve && <span className="tag warn">예비</span>}
                        </span>
                        <span className="small muted">{[j.org, j.position].filter(Boolean).join(" / ") || "소속 미확인"}</span>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div className="small muted">
                  {it.source === "g2b" ? "심사위원 명단이 아직 공고문에서 확인되지 않았습니다(늦게 공개하는 공모가 많음)." : "공개된 심사위원 명단이 없습니다."}
                </div>
              )}
              {d.jurors.length > 0 && <div className="small muted" style={{ marginTop: 6 }}>숫자는 위촉/예비 횟수(이 화면에 모인 공모 기준). 이름을 누르면 심사위원 상세로 갑니다.</div>}
            </section>

            <section className="panel">
              <h3>발주처</h3>
              <div className="corg">
                <b>{it.org_name ?? "미확인"}</b>
                {ins && ins.org.count > 0 && <span className="jcount">{ins.org.count}건</span>}
                {it.org_type && <span className="tag">{it.org_type}</span>}
              </div>
              {d.dept && d.dept !== it.org_name && <div className="small muted">{d.dept}</div>}
              {ins && ins.org.recent.length > 0 && (
                <>
                  <div className="small muted" style={{ margin: "8px 0 2px" }}>
                    이 발주처의 다른 공모
                  </div>
                  <RecentList rows={ins.org.recent} empty="" />
                </>
              )}
            </section>

            {d.winners.length > 0 && (
              <section className="panel">
                <h3>당선·입상작</h3>
                <ul className="crecent">
                  {d.winners.map((w) => (
                    <li key={w.rank_sn}>
                      <span className={`tag${w.is_winner ? "" : " warn"}`}>{w.award ?? `${w.rank_sn}등`}</span>
                      <span className="name">
                        {(firms.get(w.rank_sn) ?? []).length
                          ? firms.get(w.rank_sn)!.map((f, k) => (
                              <span key={f.key}>
                                {k > 0 && ", "}
                                <Link href={architectHref(f.key)}>{f.name}</Link>
                              </span>
                            ))
                          : w.company}
                      </span>
                      {w.designer && <span className="small muted">대표설계자 {w.designer}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {(d.entrants.length > 0 || d.entryCount != null) && (
              <section className="panel">
                <h3>참가 사무소{d.entryCount != null ? ` · 응모 ${d.entryCount}팀` : ""}</h3>
                <p className="small muted">
                  {d.entryCount != null ? `심사의견서의 심사번호로 센 응모작은 ${d.entryCount}팀입니다. ` : ""}
                  {d.entrants.length > 0
                    ? `심사결과(의결서)에서 이름이 확인된 사무소는 ${d.entrants.length}곳입니다. 미입상 사무소는 대부분 이름이 공개되지 않습니다.`
                    : "사무소 이름은 당선·입상작에서 확인하세요. 미입상 사무소는 이름이 공개되지 않습니다."}
                </p>
                <ul className="crecent">
                  {d.entrants.map((e) => (
                    <li key={e.name}>
                      <span className={`tag${e.prize ? "" : " muted"}`}>{e.prize ? "입상" : "참가"}</span>
                      <span className="name">{e.name}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {d.opinion && (
              <section className="panel">
                <h3>심사평</h3>
                <p className="small muted">
                  건축HUB 심사의견서에서 읽은 글자입니다.{d.opinion.ocr ? " 스캔본을 글자 인식(OCR)으로 읽어 틀린 글자가 있을 수 있으니 원문 PDF와 함께 보세요." : ""}
                </p>
                <div className="opinion-md">
                  <ReactMarkdown>{d.opinion.md}</ReactMarkdown>
                </div>
                <details className="opinion-raw">
                  <summary>원문 글자 그대로 보기</summary>
                  <div className="opinion-text">{d.opinion.text}</div>
                </details>
              </section>
            )}

            {d.resultFiles.length > 0 && (
              <section className="panel">
                <h3>심사결과 서류</h3>
                <ul className="crecent">
                  {d.resultFiles.map((f) => (
                    <li key={f.kind}>
                      <span className="tag">{RESULT_KIND[f.kind] ?? "서류"}</span>
                      <a className="name" href={`/api/competitions/hub-file?id=${it.id}&kind=${f.kind}`} target="_blank" rel="noreferrer">
                        {f.name}
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="small muted">건축HUB에 공개된 원문 PDF입니다. 심사위원별 심사의견은 원문에서 확인하세요.</p>
              </section>
            )}
          </div>
        </div>

        {Boolean(insErr) && <div className="notice error">{errorText(insErr)}</div>}
        {!ins && !insErr && <p className="small muted">분석 자료를 불러오는 중…</p>}
        {ins && <JuryAnalysis d={d} ins={ins} />}
        {ins && <CompetitionAnalysis d={d} ins={ins} />}

        <div className="notice info small">
          이 페이지의 정보는 공고 때 공개된 자료(건축HUB·세움터·프로젝트 서울·나라장터 공고와 첨부 공고문)를 기준으로 모았습니다. 공고 뒤 바뀐 내용은 발주기관 원문에서
          확인하세요. 분석 지표는 이 화면에 모인 공모만으로 계산한 참고값입니다.
        </div>
      </div>
    </JuryShell>
  );
}

const RESULT_KIND: Record<string, string> = {
  result: "심사결과",
  opinion: "심사의견",
  vote: "투표·점수",
  method: "심사방식",
  review: "검토의견",
  contact: "사전접촉",
};

function Pair({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{children || <span className="muted">-</span>}</dd>
    </>
  );
}

/** 심사위원 분석: 지표 비교 · 동일 권역/분야 위촉 · 소재지 · 유형 */
function JuryAnalysis({ d, ins }: { d: CompetitionDetail; ins: CompetitionInsight }) {
  const it = d.item;
  const rows = d.jurors
    .filter((j) => !j.reserve)
    .map((j) => ({ j, s: ins.jurors.find((x) => x.judge_no === j.judge_no) }))
    .filter((r): r is { j: CompetitionDetail["jurors"][number]; s: InsightJuror } => Boolean(r.s));
  if (!rows.length)
    return (
      <section className="panel" id="jury">
        <h3>위촉된 심사위원 분석</h3>
        <div className="small muted">심사위원 명단이 없어 분석할 수 없습니다.</div>
      </section>
    );

  const avg = (f: (s: InsightJuror) => number | null) => {
    const v = rows.map((r) => f(r.s)).filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const metrics: { k: string; f: (s: InsightJuror) => number | null; mine: number | null; fmt: (v: number | null) => string; other?: number | null }[] = [
    { k: "위촉횟수", f: (s) => s.appoint, mine: null, fmt: (v) => (v == null ? "-" : `${Math.round(v * 10) / 10}회`), other: ins.jurorAvg.appoint },
    { k: "지역 다양성(시도 수)", f: (s) => s.sido_count, mine: null, fmt: (v) => (v == null ? "-" : `${Math.round(v * 10) / 10}곳`), other: ins.jurorAvg.sido_count },
    { k: "분야 집중도", f: (s) => (s.total ? (s.top_usage_n / s.total) * 100 : null), mine: null, fmt: (v) => (v == null ? "-" : `${Math.round(v)}%`) },
    { k: "평균 연면적", f: (s) => s.avg_scale, mine: num(it.scale_m2), fmt: m2 },
    { k: "평균 설계비", f: (s) => s.avg_fee, mine: num(it.design_fee), fmt: (v) => (v ? shortWon(v) : "-") },
    { k: "평균 공사비", f: (s) => s.avg_cost, mine: num(it.construct_cost), fmt: (v) => (v ? shortWon(v) : "-") },
  ];

  const sameSido = rows.filter((r) => it.sido && r.s.main_sido === it.sido).length;
  const sidoCounts = countBy(rows.map((r) => r.s.main_sido ?? "미확인"));
  const roleCounts = countBy(rows.map((r) => roleOf(r.j.org) ?? "미확인"));
  const allRows = d.jurors
    .map((j) => ({ j, s: ins.jurors.find((x) => x.judge_no === j.judge_no) }))
    .filter((r): r is { j: CompetitionDetail["jurors"][number]; s: InsightJuror } => Boolean(r.s));
  const KEYS = ["appoint", "sido", "focus", "scale", "site", "fee", "cost"] as const;
  const LABELS = ["위촉횟수", "지역다양성", "분야집중도", "평균 연면적", "평균 대지면적", "평균 설계비", "평균 공사비"];
  const siteMine = num(d.extra?.siteArea ?? null);
  const mineRaw = [null, null, null, m2(num(it.scale_m2)), m2(siteMine), num(it.design_fee) ? shortWon(num(it.design_fee)!) : "-", num(it.construct_cost) ? shortWon(num(it.construct_cost)!) : "-"];
  const chartGroups: MetricGroup[] = KEYS.map((k, g) => ({
    label: LABELS[g],
    other: ins.pct.other[k],
    mine: ins.pct.mine[k] ?? null,
    mineRaw: mineRaw[g] ?? undefined,
    hasMine: g >= 3,
  }));
  const chartJurors: MetricJuror[] = rows.map((r) => {
    const p = ins.pct.jurors.find((x) => x.judge_no === r.j.judge_no);
    const raws = [
      `${r.s.appoint}회 위촉`,
      `${r.s.sido_count}개 시도`,
      r.s.total ? `최다 분야 ${r.s.top_usage_n}/${r.s.total}회` : "",
      `평균 ${m2(r.s.avg_scale)}`,
      `평균 ${m2(ins.pct.site[r.j.judge_no] ?? null)}`,
      r.s.avg_fee ? `평균 ${shortWon(r.s.avg_fee)}` : "",
      r.s.avg_cost ? `평균 ${shortWon(r.s.avg_cost)}` : "",
    ];
    return { no: r.j.judge_no, name: r.j.name, pct: KEYS.map((k) => p?.[k] ?? null), raw: raws };
  });

  return (
    <section className="panel" id="jury">
      <h3>위촉된 심사위원 분석</h3>
      <div className="cards">
        <div className="card">
          <div className="k">심사위원 평균 위촉횟수</div>
          <div className="v">{metrics[0].fmt(avg(metrics[0].f))}</div>
          <div className="small muted">전체 심사위원 평균 {metrics[0].fmt(ins.jurorAvg.appoint)}</div>
        </div>
        <div className="card">
          <div className="k">동일 권역 심사위원 비율</div>
          <div className="v">{it.sido ? `${pctOf(sameSido, rows.length)}%` : "-"}</div>
          <div className="small muted">{it.sido ? `주 활동 지역이 ${it.sido}인 위원 ${sameSido}명` : "공모 지역 미확인"}</div>
        </div>
        <div className="card">
          <div className="k">동일 분야 경험</div>
          <div className="v">{it.usage ? `${rows.filter((r) => r.s.same_usage > 1).length}명` : "-"}</div>
          <div className="small muted">{it.usage ? `${it.usage} 공모를 이전에 심사한 위원` : "주용도 미확인"}</div>
        </div>
        <div className="card">
          <div className="k">심사위원 유형</div>
          <div className="v" style={{ fontSize: 16 }}>
            {roleCounts.map((c) => `${c.key} ${c.n}`).join(" · ")}
          </div>
        </div>
      </div>

      <h4 className="small">심사위원 지표 평균값 분석</h4>
      <div className="small muted">
        회색 막대는 심사위원별 위촉 공모 지표가 전체 심사위원 가운데 어디쯤인지(백분위), 분홍 막대는 본 공모의 규모·비용을 같은 기준으로 환산한 값입니다.
        빨간 꺾은선은 본 공모 위원들의 평균, 검은 꺾은선은 다른 공모에 위촉된 위원들의 평균입니다.
      </div>
      <JuryMetricChart groups={chartGroups} jurors={chartJurors} />
      <div className="share2">
        <ShareBars
          title="심사위원별 동일 권역 위촉 비율"
          sameLabel={it.sido ? sidoShort(it.sido) : null}
          otherLabel="기타 권역"
          empty="공모 지역이 확인되지 않아 비교할 수 없습니다."
          rows={allRows.map((r) => ({ no: r.j.judge_no, label: `${r.j.name} (${r.j.reserve ? "예비" : sidoShort(r.s.main_sido)})`, same: r.s.same_sido, total: r.s.total }))}
        />
        <ShareBars
          title="심사위원별 동일 분야 위촉 비율"
          sameLabel={it.usage}
          otherLabel="기타 분야"
          empty="주용도가 확인되지 않아 비교할 수 없습니다."
          rows={allRows.map((r) => ({ no: r.j.judge_no, label: r.j.reserve ? `${r.j.name} (예비)` : r.j.name, same: r.s.same_usage, total: r.s.total }))}
        />
      </div>

      <div className="cgrid">
        <div>
          <h4 className="small">심사위원 주 활동 지역 구성</h4>
          <Counts items={sidoCounts} total={rows.length} />
        </div>
        <div>
          <h4 className="small">심사위원 유형 구성</h4>
          <Counts items={roleCounts} total={rows.length} />
        </div>
      </div>
      <div className="small muted">
        주 활동 지역은 그 위원이 가장 많이 위촉된 공모의 지역이고, 유형은 소속 이름으로 어림한 값입니다. 백분위·평균은 값이 있는 공모만으로 계산합니다(대지면적은 공고문에서 읽힌 공모만).
      </div>
    </section>
  );
}

/** 공모 분석: 준비 기간 · 분기별 발주 · 같은 분야/지역 최근 공모 · 규모와 비용 비교 */
function CompetitionAnalysis({ d, ins }: { d: CompetitionDetail; ins: CompetitionInsight }) {
  const it = d.item;
  const all = ins.groups.find((g) => g.key === "all");
  const byMethod = ins.groups.find((g) => g.key === "method");
  const prepMax = Math.max(ins.prepDays ?? 0, all?.prep ?? 0, byMethod?.prep ?? 0, 1);
  const scale = num(it.scale_m2);
  const fee = num(it.design_fee);
  const cost = num(it.construct_cost);
  const mine = {
    scale,
    fee,
    cost,
    fee_m2: scale && fee ? fee / scale : null,
    cost_m2: scale && cost ? cost / scale : null,
  };
  const compare: { k: keyof typeof mine; label: string; fmt: (v: number | null) => string }[] = [
    { k: "scale", label: "연면적", fmt: m2 },
    { k: "fee", label: "설계비", fmt: (v) => (v ? shortWon(v) : "-") },
    { k: "cost", label: "공사비", fmt: (v) => (v ? shortWon(v) : "-") },
    { k: "fee_m2", label: "㎡당 설계비", fmt: (v) => (v ? shortWon(v) : "-") },
    { k: "cost_m2", label: "㎡당 공사비", fmt: (v) => (v ? shortWon(v) : "-") },
  ];

  return (
    <section className="panel" id="analysis">
      <h3>공모전 데이터 분석</h3>
      <div className="cgrid">
        <div>
          <h4 className="small">공모 준비 기간 (공고일 → 작품 제출 마감)</h4>
          <ul className="clist wide">
            <li>
              <span className="nowrap">본 공모</span>
              <Bar value={ins.prepDays} max={prepMax} color="#f78fb3" />
              <span className="num small">{ins.prepDays != null ? `${ins.prepDays}일` : "-"}</span>
            </li>
            {[all, byMethod].filter(Boolean).map((g) => (
              <li key={g!.key}>
                <span className="nowrap">{g!.label} 평균</span>
                <Bar value={g!.prep} max={prepMax} color="#9aa7b8" />
                <span className="num small">{g!.prep != null ? `${Math.round(g!.prep)}일` : "-"}</span>
              </li>
            ))}
          </ul>
          {it.method === "제안" && <div className="small muted">제안공모 최소 권장 준비 기간은 20일입니다(참고).</div>}
        </div>
        <div>
          <h4 className="small">규모와 비용 비교 (중앙값, 최근 3년)</h4>
          <div className="table-wrap">
            <table className="data compact">
              <thead>
                <tr>
                  <th />
                  <th className="num">본 공모</th>
                  {ins.groups.map((g) => (
                    <th key={g.key} className="num">
                      {g.label}
                      <div className="small muted">{g.n.toLocaleString()}건</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {compare.map((c) => (
                  <tr key={c.k} className="main">
                    <td className="nowrap">{c.label}</td>
                    <td className="num">
                      <b>{c.fmt(mine[c.k])}</b>
                    </td>
                    {ins.groups.map((g) => {
                      const v = g[c.k];
                      const m = mine[c.k];
                      const diff = m && v ? Math.round((m / v - 1) * 100) : null;
                      return (
                        <td key={g.key} className="num">
                          {c.fmt(v)}
                          {diff != null && (
                            <div className={`small ${diff >= 0 ? "up" : "down"}`}>
                              {diff >= 0 ? "▲" : "▼"} {Math.abs(diff)}%
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="small muted">▲▼는 본 공모가 각 집단의 중앙값보다 얼마나 크거나 작은지입니다.</div>
        </div>
      </div>

      <div className="cgrid">
        <div>
          <h4 className="small">&apos;{it.usage ?? "같은 분야"}&apos; 분야 공모 발주 현황 (분기별)</h4>
          {it.usage ? <Columns items={ins.quarters} k="usage" label={it.usage} /> : <div className="small muted">주용도 미확인</div>}
          <h4 className="small" style={{ marginTop: 12 }}>
            같은 분야 최근 공모
          </h4>
          <RecentList rows={ins.recentUsage} empty="같은 분야 공모가 없습니다." />
          {it.usage && (
            <Link className="small" href={`/competitions?usage=${encodeURIComponent(it.usage)}`}>
              + 더보기
            </Link>
          )}
        </div>
        <div>
          <h4 className="small">&apos;{it.sido ?? "같은 지역"}&apos; 권역 공모 발주 현황 (분기별)</h4>
          {it.sido ? <Columns items={ins.quarters} k="sido" label={it.sido} /> : <div className="small muted">지역 미확인</div>}
          <h4 className="small" style={{ marginTop: 12 }}>
            같은 권역 최근 공모
          </h4>
          <RecentList rows={ins.recentSido} empty="같은 지역 공모가 없습니다." />
          {it.sido && (
            <Link className="small" href={`/competitions?sido=${encodeURIComponent(it.sido)}`}>
              + 더보기
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

function countBy(vals: string[]): JurorCount[] {
  const m = new Map<string, number>();
  for (const v of vals) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
}
