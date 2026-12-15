"use client";
// 심사위원·건축가 상세의 그래프: 위촉 공모 규모(연면적·㎡당 공사비), 당선·입상 건축가(소재지 도넛 + 순위), 공동 위촉 심사위원 관계도.
// 색: 하나의 계열은 브랜드 파랑, '동일 권역 외'·참고선은 회색. 값·이름 글자는 글자색으로만 쓴다.
import Link from "next/link";
import { useState } from "react";
import type { JurorDetail } from "@/lib/competition-types";
import { architectHref, jurorHref } from "./juryParts";

const BRAND = "var(--brand)";
const GRAY = "#cfd6df";
const n = (v: string | number | null | undefined) => (v == null || v === "" ? null : Number(v));
const fmt = (v: number, d = 0) => v.toLocaleString("ko-KR", { maximumFractionDigits: d });
/** 원 → "만원"(㎡당 값처럼 작은 금액) */
const man = (won: number) => `${fmt(won / 10_000, won < 1_000_000 ? 1 : 0)}만원`;

/* ---------------- 위촉 공모 규모: 연면적 × ㎡당 공사비 ---------------- */

type ScalePoint = { id: string; title: string; area: number; cost: number | null; fee: number | null };

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function Tile({ k, v, cmp, note }: { k: string; v: string; cmp?: string; note?: string }) {
  return (
    <div className="card">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      <div className="small muted">{[cmp, note].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

/** 연면적(가로, 로그 눈금)과 ㎡당 공사비(세로) 점 그래프 + 전체 공모 중앙값 참고선 */
type ScaleRow = { id: string; title: string; scale_m2: string | number | null; construct_cost: string | number | null; design_fee: string | number | null };

export function ScaleChart({ rows, scaleRef, kind = "위촉", listName = "위촉된 공모" }: { rows: ScaleRow[]; scaleRef: JurorDetail["scaleRef"]; kind?: string; listName?: string }) {
  const [hover, setHover] = useState<ScalePoint | null>(null);
  const pts: ScalePoint[] = rows
    .map((r) => {
      const area = n(r.scale_m2);
      const cost = n(r.construct_cost);
      const fee = n(r.design_fee);
      // 단위가 틀린 값(㎡당 30만 원 미만·3천만 원 초과)은 뺀다
      const ok = (v: number | null, lo: number, hi: number) => (v && v > 0 && v / area! >= lo && v / area! <= hi ? v / area! : null);
      return area && area >= 30 ? { id: r.id, title: r.title, area, cost: ok(cost, 300_000, 30_000_000), fee: ok(fee, 5_000, 3_000_000) } : null;
    })
    .filter((p): p is ScalePoint => p != null);
  const withCost = pts.filter((p) => p.cost != null) as (ScalePoint & { cost: number })[];
  const mArea = median(pts.map((p) => p.area));
  const mCost = median(withCost.map((p) => p.cost));
  const mFee = median(pts.filter((p) => p.fee != null).map((p) => p.fee!));
  const vs = (mine: number | null, all: number | null) => (mine != null && all ? `전체 중앙값의 ${Math.round((mine / all) * 100)}%` : undefined);

  // 그래프 틀
  const W = 640, H = 300, L = 64, R = 16, T = 16, B = 40;
  const xs = withCost.map((p) => p.area);
  const ys = withCost.map((p) => p.cost);
  const x0 = Math.log10(Math.max(30, Math.min(...xs, scaleRef.area ?? Infinity) * 0.8));
  const x1 = Math.log10(Math.max(...xs, scaleRef.area ?? 0) * 1.25);
  const yMax = Math.max(...ys, scaleRef.costPerM2 ?? 0) * 1.1 || 1;
  const X = (a: number) => L + ((Math.log10(a) - x0) / (x1 - x0 || 1)) * (W - L - R);
  const Y = (c: number) => T + (1 - c / yMax) * (H - T - B);
  const xTicks = [100, 300, 1_000, 3_000, 10_000, 30_000, 100_000, 300_000].filter((t) => Math.log10(t) >= x0 && Math.log10(t) <= x1);
  const yStep = [500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000].find((s) => yMax / s <= 6) ?? 20_000_000;
  const yTicks = Array.from({ length: Math.floor(yMax / yStep) + 1 }, (_, k) => k * yStep);

  return (
    <div>
      <div className="cards">
        <Tile k={`${kind} 공모 연면적(중앙값)`} v={mArea ? `${fmt(mArea)}㎡` : "-"} cmp={vs(mArea, scaleRef.area)} note={`${pts.length}건`} />
        <Tile k="㎡당 공사비(중앙값)" v={mCost ? man(mCost) : "-"} cmp={vs(mCost, scaleRef.costPerM2)} note={`${withCost.length}건`} />
        <Tile k="㎡당 설계비(중앙값)" v={mFee ? man(mFee) : "-"} cmp={vs(mFee, scaleRef.feePerM2)} />
      </div>
      {withCost.length < 2 ? (
        <div className="small muted">연면적과 공사비가 함께 있는 {kind} 공모가 {withCost.length}건이라 그래프를 그리지 않습니다.</div>
      ) : (
        <div style={{ position: "relative", maxWidth: W }}>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${kind} 공모의 연면적과 ㎡당 공사비 점 그래프`}>
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke="var(--line)" />
                <text x={L - 6} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">
                  {t ? man(t) : "0"}
                </text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={t} x={X(t)} y={H - B + 16} textAnchor="middle" fontSize="11" fill="var(--muted)">
                {t >= 10_000 ? `${fmt(t / 10_000)}만㎡` : `${fmt(t)}㎡`}
              </text>
            ))}
            <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill="var(--muted)">
              연면적(로그 눈금)
            </text>
            {scaleRef.costPerM2 != null && scaleRef.costPerM2 < yMax && (
              <g>
                <line x1={L} x2={W - R} y1={Y(scaleRef.costPerM2)} y2={Y(scaleRef.costPerM2)} stroke="var(--muted)" strokeDasharray="4 4" strokeWidth={1.5} />
                <text x={W - R} y={Y(scaleRef.costPerM2) - 6} textAnchor="end" fontSize="11" fill="var(--muted)">
                  전체 공모 중앙값 {man(scaleRef.costPerM2)}/㎡
                </text>
              </g>
            )}
            {withCost.map((p) => (
              <g key={p.id} onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)} style={{ cursor: "pointer" }}>
                <circle cx={X(p.area)} cy={Y(p.cost)} r={12} fill="transparent" />
                <circle cx={X(p.area)} cy={Y(p.cost)} r={hover?.id === p.id ? 6 : 4.5} fill={BRAND} stroke="#fff" strokeWidth={2} />
              </g>
            ))}
          </svg>
          {hover && (
            <div
              className="small"
              style={{
                position: "absolute",
                left: `${(X(hover.area) / W) * 100}%`,
                top: `${(Y(hover.cost!) / H) * 100}%`,
                transform: "translate(-50%, calc(-100% - 12px))",
                background: "#fff",
                border: "1px solid var(--line-strong)",
                borderRadius: 6,
                padding: "6px 8px",
                pointerEvents: "none",
                maxWidth: 280,
                boxShadow: "0 2px 8px rgba(0,0,0,.08)",
              }}
            >
              <b>{hover.title}</b>
              <div>
                연면적 {fmt(hover.area)}㎡ · ㎡당 공사비 {man(hover.cost!)}
                {hover.fee != null && ` · ㎡당 설계비 ${man(hover.fee)}`}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="small muted">
        점 하나가 {kind === "위촉" ? "위촉된" : `${kind}한`} 공모 하나입니다(연면적과 공사비가 공개된 공모만, 세움터 공모는 공고된 공사비 기준). 점선은 빌드톡에 모인 전체 공모의 중앙값입니다. 공모별 값은 아래 &apos;{listName}&apos; 표에도
        있습니다.
      </div>
    </div>
  );
}

/* ---------------- 당선·입상 건축가: 소재지 도넛 + 순위 ---------------- */

type Firm = JurorDetail["firms"][number];

function Donut({ segs }: { segs: { label: string; n: number; same: boolean }[] }) {
  const total = segs.reduce((a, b) => a + b.n, 0);
  const R = 70, r = 56, C = 90;
  const starts = segs.map((_, k) => segs.slice(0, k).reduce((a, b) => a + b.n, 0));
  const arcs = segs.map((s, k) => {
    const a0 = (starts[k] / total) * Math.PI * 2 - Math.PI / 2;
    const a1 = ((starts[k] + s.n) / total) * Math.PI * 2 - Math.PI / 2;
    const gap = segs.length > 1 ? 0.02 : 0; // 조각 사이 틈
    const p = (a: number, rad: number) => `${C + rad * Math.cos(a)} ${C + rad * Math.sin(a)}`;
    const large = a1 - a0 - gap * 2 > Math.PI ? 1 : 0;
    const d =
      segs.length === 1
        ? `M ${C} ${C - R} A ${R} ${R} 0 1 1 ${C - 0.01} ${C - R} L ${C - 0.01} ${C - r} A ${r} ${r} 0 1 0 ${C} ${C - r} Z`
        : `M ${p(a0 + gap, R)} A ${R} ${R} 0 ${large} 1 ${p(a1 - gap, R)} L ${p(a1 - gap, r)} A ${r} ${r} 0 ${large} 0 ${p(a0 + gap, r)} Z`;
    const mid = (a0 + a1) / 2;
    return { ...s, d, lx: C + (R + 16) * Math.cos(mid), ly: C + (R + 16) * Math.sin(mid), mid };
  });
  return (
    <svg viewBox="-60 -10 300 200" width="100%" style={{ maxWidth: 300 }} role="img" aria-label="사무소 소재지 분포">
      {arcs.map((a) => (
        <path key={a.label + a.same} d={a.d} fill={a.same ? BRAND : GRAY}>
          <title>
            {a.label} {a.n}회{a.same ? " (공모와 같은 지역)" : ""}
          </title>
        </path>
      ))}
      {/* 이름은 시도마다 한 번만(가장 큰 조각에), 그 시도 전체 횟수로 */}
      {arcs
        .filter((a) => arcs.filter((b) => b.label === a.label).every((b) => b.n < a.n || b === a || (b.n === a.n && arcs.indexOf(b) > arcs.indexOf(a))))
        .map((a) => ({ ...a, sum: arcs.filter((b) => b.label === a.label).reduce((x, b) => x + b.n, 0) }))
        .filter((a) => a.sum / total >= 0.06)
        .map((a) => (
          <text key={`t${a.label}`} x={a.lx} y={a.ly + 4} fontSize="11" fill="var(--text)" textAnchor={Math.cos(a.mid) > 0.2 ? "start" : Math.cos(a.mid) < -0.2 ? "end" : "middle"}>
            {a.label} ({a.sum})
          </text>
        ))}
      <text x={C} y={C - 2} textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--text)">
        {total}
      </text>
      <text x={C} y={C + 16} textAnchor="middle" fontSize="11" fill="var(--muted)">
        회
      </text>
    </svg>
  );
}

export function FirmPanel({ title, firms, kind, empty }: { title: string; firms: Firm[]; kind: "win" | "prize"; empty: string }) {
  const [all, setAll] = useState(false);
  const list = firms.filter((f) => f[kind] > 0).sort((a, b) => b[kind] - a[kind] || a.name.localeCompare(b.name));
  const total = list.reduce((a, f) => a + f[kind], 0);
  const same = list.reduce((a, f) => a + (kind === "win" ? f.winSame : f.prizeSame), 0);
  // 도넛 조각: 소재지(시도)별로, 공모와 같은 지역인 횟수와 아닌 횟수를 나눈다
  const seg = new Map<string, { label: string; n: number; same: boolean }>();
  for (const f of list) {
    const label = f.sido ?? "소재지 미확인";
    const s = kind === "win" ? f.winSame : f.prizeSame;
    const o = f[kind] - s;
    if (s) seg.set(`${label}|1`, { label, same: true, n: (seg.get(`${label}|1`)?.n ?? 0) + s });
    if (o) seg.set(`${label}|0`, { label, same: false, n: (seg.get(`${label}|0`)?.n ?? 0) + o });
  }
  const segs = [...seg.values()].sort((a, b) => Number(b.same) - Number(a.same) || b.n - a.n);
  const shown = all ? list : list.slice(0, 5);
  return (
    <div className="firm-panel">
      <h4 style={{ margin: "0 0 4px" }}>
        {title} <span className="small muted">(총 {list.length}곳)</span>
      </h4>
      {!list.length ? (
        <div className="small muted">{empty}</div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: 12, alignItems: "start" }}>
          <div>
            <b className="small" style={{ display: "block" }}>소재지</b>
            <Donut segs={segs} />
            <div className="small" style={{ display: "flex", gap: "4px 12px", justifyContent: "center", flexWrap: "wrap" }}>
              <span>
                <i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: BRAND, marginRight: 4 }} />
                공모와 같은 지역 {same}회
              </span>
              <span>
                <i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: GRAY, marginRight: 4 }} />
                다른 지역·미확인 {total - same}회
              </span>
            </div>
          </div>
          <div>
            <b className="small">순위</b>
            <ol style={{ listStyle: "none", padding: 0, margin: "4px 0 0", display: "grid", gap: 6 }}>
              {shown.map((f) => (
                <li key={f.key} style={{ border: "1px solid var(--line)", borderRadius: 6, padding: "6px 10px", display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Link href={architectHref(f.key)} className="nowrap" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {f.name}
                    </Link>
                    <span className="small muted">{f.sido ?? "소재지 미확인"}</span>
                  </span>
                  <span className="tag" style={{ background: "var(--brand-soft)", color: "var(--brand-deep)", fontWeight: 700 }}>
                    {f[kind]}회
                  </span>
                </li>
              ))}
            </ol>
            {list.length > 5 && (
              <button type="button" className="link-btn small" onClick={() => setAll(!all)}>
                {all ? "접기" : `${list.length - 5}곳 더 보기`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- 관계도: 가운데 한 사람(사무소), 둘레에 자주 함께한 상대 ---------------- */

export type RelNode = { id: string; name: string; sub?: string | null; n: number; href: string };

export function RelationGraph({ center, nodes: all, unit, label, note }: { center: string; nodes: RelNode[]; unit: string; label: string; note: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const top = all.slice(0, 14);
  if (!top.length) return <div className="small muted">관계 기록이 없습니다.</div>;
  const W = 640, H = 420, C = { x: W / 2, y: H / 2 }, Rr = 165;
  const max = Math.max(...top.map((c) => c.n));
  const nodes = top.map((c, k) => {
    const a = (k / top.length) * Math.PI * 2 - Math.PI / 2;
    return { ...c, x: C.x + Rr * Math.cos(a) * 1.35, y: C.y + Rr * Math.sin(a), a };
  });
  const short = (t: string, m: number) => (t.length > m ? `${t.slice(0, m - 1)}…` : t);
  return (
    <div style={{ maxWidth: W }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={label}>
        {nodes.map((c) => (
          <line
            key={`l${c.id}`}
            x1={C.x}
            y1={C.y}
            x2={c.x}
            y2={c.y}
            stroke={hover && hover !== c.id ? "var(--line)" : BRAND}
            strokeOpacity={hover === c.id ? 1 : 0.35 + 0.5 * (c.n / max)}
            strokeWidth={1.5 + 6 * (c.n / max)}
            strokeLinecap="round"
          />
        ))}
        <circle cx={C.x} cy={C.y} r={center.length > 4 ? 46 : 34} fill={BRAND} />
        <text x={C.x} y={C.y + 6} textAnchor="middle" fontSize={center.length > 4 ? 13 : 16} fontWeight="700" fill="#fff">
          {short(center, 8)}
        </text>
        {nodes.map((c) => (
          <a key={c.id} href={c.href}>
            <g onMouseEnter={() => setHover(c.id)} onMouseLeave={() => setHover(null)} style={{ cursor: "pointer" }}>
              <circle cx={c.x} cy={c.y} r={10 + 8 * (c.n / max)} fill="#fff" stroke={BRAND} strokeWidth={2} />
              <text x={c.x} y={c.y + 5} textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--text)">
                {c.n}
              </text>
              <text x={c.x} y={Math.sin(c.a) < -0.3 ? c.y - (16 + 8 * (c.n / max)) : c.y + 22 + 8 * (c.n / max) + 6} textAnchor="middle" fontSize={c.name.length > 6 ? 13 : 15} fill="var(--text)">
                {short(c.name, 10)}
              </text>
              <title>
                {c.name}
                {c.sub ? ` · ${c.sub}` : ""} · {unit} {c.n}회
              </title>
            </g>
          </a>
        ))}
      </svg>
      <div className="small muted">{note}</div>
    </div>
  );
}

export function CoJurorGraph({ name, co }: { name: string; co: JurorDetail["coJurors"] }) {
  const top = co.slice(0, 14);
  if (!top.length) return <div className="small muted">함께 위촉된 심사위원 기록이 없습니다.</div>;
  return (
    <RelationGraph
      center={name}
      nodes={co.map((c) => ({ id: c.judge_no, name: c.name, sub: c.org, n: c.n, href: jurorHref(c.judge_no) }))}
      unit="함께 위촉"
      label={`${name} 위원과 함께 위촉된 심사위원 관계도`}
      note={`가운데가 이 위원, 둘레가 같은 공모에 함께 위촉된 위원입니다(많이 함께한 ${top.length}명). 원 안 숫자와 선 굵기가 함께 위촉된 횟수입니다. 이름을 누르면 그 위원 화면으로 갑니다.`}
    />
  );
}

/* ---------------- 설계공모 상세: 심사위원 지표 평균값 분석 ---------------- */

export type MetricJuror = { no: string; name: string; pct: (number | null)[]; raw: string[] };
export type MetricGroup = { label: string; mine: number | null; mineRaw?: string; other: number | null; hasMine: boolean };

const PINK = "#f2a7a7";
const RED = "#e5484d";
const INK = "#3a3d42";
const GRAYS = ["#d9dde3", "#e1e4e9", "#d3d8de", "#e6e9ed", "#dde1e6", "#d6dbe1", "#e3e6ea", "#dadee4", "#e8eaee"];

/**
 * 지표마다 위원별 회색 막대(전체 심사위원 중 백분위), 본 공모 분홍 막대(같은 분포에서의 위치),
 * 빨간 꺾은선 = 이 공모 위원 평균, 검은 꺾은선 = 다른 공모 위원 평균.
 */
export function JuryMetricChart({ groups, jurors }: { groups: MetricGroup[]; jurors: MetricJuror[] }) {
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const W = 960, H = 300, L = 48, R = 12, T = 14, B = 34;
  const gw = (W - L - R) / groups.length;
  const slots = jurors.length + 1;
  const bw = Math.max(4, Math.min(14, (gw * 0.62) / slots));
  const y = (p: number) => T + (1 - p) * (H - T - B);
  const cx = (g: number) => L + gw * g + gw / 2;
  const avg = (g: number) => {
    const v = jurors.map((j) => j.pct[g]).filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const line = (vals: (number | null)[]) =>
    vals
      .map((v, g) => (v == null ? null : `${cx(g).toFixed(1)},${y(v).toFixed(1)}`))
      .reduce<string[][]>((acc, pt) => {
        if (pt == null) acc.push([]);
        else acc[acc.length - 1].push(pt);
        return acc;
      }, [[]])
      .filter((seg) => seg.length > 1)
      .map((seg) => `M${seg.join("L")}`)
      .join("");
  const mineAvg = groups.map((_, g) => avg(g));
  const others = groups.map((g) => g.other);
  const pct = (v: number | null) => (v == null ? "-" : `${Math.round(v * 100)}%`);
  const show = (e: React.MouseEvent, lines: string[]) => {
    const box = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
    setTip({ x: e.clientX - box.left, y: e.clientY - box.top, lines });
  };
  return (
    <div className="mchart" style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="심사위원 지표 평균값 분석" onMouseLeave={() => setTip(null)}>
        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((p) => (
          <g key={p}>
            <line x1={L} x2={W - R} y1={y(p)} y2={y(p)} stroke="#eceef1" />
            <text x={L - 8} y={y(p) + 4} textAnchor="end" fontSize="11" fill="var(--muted, #6b7280)">
              {p * 100}%
            </text>
          </g>
        ))}
        {groups.map((g, gi) => {
          const x0 = cx(gi) - (slots * (bw + 2)) / 2;
          return (
            <g key={g.label}>
              {jurors.map((j, k) => {
                const v = j.pct[gi];
                if (v == null) return null;
                return (
                  <rect key={j.no} x={x0 + k * (bw + 2)} y={y(v)} width={bw} height={Math.max(1, y(0) - y(v))} rx={2} fill={GRAYS[k % GRAYS.length]}
                    onMouseMove={(e) => show(e, [`${j.name} · ${g.label}`, `백분위 ${pct(v)}`, j.raw[gi]].filter(Boolean))} />
                );
              })}
              {g.hasMine && g.mine != null && (
                <rect x={x0 + jurors.length * (bw + 2)} y={y(g.mine)} width={bw} height={Math.max(1, y(0) - y(g.mine))} rx={2} fill={PINK}
                  onMouseMove={(e) => show(e, [`본 공모 · ${g.label}`, `백분위 ${pct(g.mine)}`, g.mineRaw ?? ""].filter(Boolean))} />
              )}
              <text x={cx(gi)} y={H - 12} textAnchor="middle" fontSize="12" fill="currentColor">
                {g.label}
              </text>
            </g>
          );
        })}
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#c9ced6" />
        <path d={line(others)} fill="none" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
        <path d={line(mineAvg)} fill="none" stroke={RED} strokeWidth={2.5} strokeLinejoin="round" />
        {groups.map((g, gi) => (
          <g key={`hit${gi}`}>
            {mineAvg[gi] != null && (
              <circle cx={cx(gi)} cy={y(mineAvg[gi]!)} r={8} fill="transparent" onMouseMove={(e) => show(e, [`위촉된 위원 평균 · ${g.label}`, `백분위 ${pct(mineAvg[gi])}`])} />
            )}
            {others[gi] != null && (
              <circle cx={cx(gi)} cy={y(others[gi]!)} r={8} fill="transparent" onMouseMove={(e) => show(e, [`타 공모 위원 평균 · ${g.label}`, `백분위 ${pct(others[gi])}`])} />
            )}
          </g>
        ))}
      </svg>
      {tip && (
        <div className="ctip" style={{ left: Math.min(tip.x + 12, 760), top: tip.y + 12 }}>
          {tip.lines.map((l, i) => (
            <div key={i} className={i ? "small" : undefined}>
              {l}
            </div>
          ))}
        </div>
      )}
      <div className="clegend">
        {jurors.map((j, k) => (
          <span key={j.no}>
            <i style={{ background: GRAYS[k % GRAYS.length] }} />
            {j.name}
          </span>
        ))}
        <span>
          <i style={{ background: PINK }} />본 공모전
        </span>
        <span>
          <i className="ln" style={{ background: RED }} />위촉된 위원 평균
        </span>
        <span>
          <i className="ln" style={{ background: INK }} />타 공모 위원 평균
        </span>
      </div>
    </div>
  );
}

/* ---------------- 설계공모 상세: 심사위원별 동일 권역·분야 위촉 비율(가로 누적 막대) ---------------- */

export type ShareRow = { no: string; label: string; same: number; total: number };

const niceMax = (v: number) => {
  const step = v <= 20 ? 5 : v <= 60 ? 10 : v <= 150 ? 20 : 50;
  return Math.max(step, Math.ceil(v / step) * step);
};

export function ShareBars({ title, rows, sameLabel, otherLabel, empty }: { title: string; rows: ShareRow[]; sameLabel: string | null; otherLabel: string; empty: string }) {
  const max = niceMax(Math.max(1, ...rows.map((r) => r.total)));
  const step = max <= 20 ? 5 : max <= 60 ? 10 : max <= 150 ? 20 : 50;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const W = 460, L = 128, R = 14, rowH = 22, T = 6;
  const H = T + rows.length * rowH + 40;
  const x = (v: number) => L + (v / max) * (W - L - R);
  return (
    <div>
      <h4 className="small">{title}</h4>
      {!sameLabel ? (
        <div className="small muted">{empty}</div>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={title}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={T} y2={T + rows.length * rowH} stroke="#eceef1" />
                <text x={x(t)} y={T + rows.length * rowH + 14} textAnchor="middle" fontSize="10" fill="var(--muted, #6b7280)">
                  {t}
                </text>
              </g>
            ))}
            <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" fontSize="11" fontWeight={600} fill="currentColor">
              위촉 횟수
            </text>
            {rows.map((r, i) => {
              const yy = T + i * rowH + 3;
              const h = rowH - 8;
              const ws = x(r.same) - x(0);
              const wo = x(r.total) - x(r.same);
              return (
                <g key={r.no}>
                  <a href={jurorHref(r.no)}>
                    <text x={4} y={yy + h - 3} fontSize="11" fill="currentColor" textDecoration="underline">
                      {r.label.length > 14 ? `${r.label.slice(0, 13)}…` : r.label}
                    </text>
                  </a>
                  <title>{`${r.label}: ${sameLabel} ${r.same}회 / 전체 ${r.total}회`}</title>
                  {r.same > 0 && <rect x={x(0)} y={yy} width={Math.max(2, ws - 1)} height={h} fill={RED} />}
                  {r.total > r.same && <rect x={x(r.same) + (r.same > 0 ? 1 : 0)} y={yy} width={Math.max(1, wo - (r.same > 0 ? 1 : 0))} height={h} fill="#e3e6ea" />}
                  {r.same > 0 && ws >= 14 && (
                    <text x={x(0) + 4} y={yy + h - 3} fontSize="10" fontWeight={700} fill="#fff">
                      {r.same}
                    </text>
                  )}
                  {r.total - r.same > 0 && wo >= 18 && (
                    <text x={x(r.same) + 5} y={yy + h - 3} fontSize="10" fill="#555b63">
                      {r.total - r.same}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <div className="clegend">
            <span>
              <i style={{ background: RED }} />
              {sameLabel}
            </span>
            <span>
              <i style={{ background: "#e3e6ea" }} />
              {otherLabel}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
