// 동명이인 심사위원 나누기(2026-12-15 대표 지시).
// 세움터·나라장터는 심사위원 번호가 없어 이름으로 번호를 붙였고(jurorIds), 그래서 이름이 같은 다른 사람이 한 명으로 묶였다.
// 소속이 거의 다 채워진 뒤(99.8%)에는 소속으로 나눌 수 있다:
// - 건축HUB 번호(진짜 번호)를 가진 사람은 건축HUB 공모에서 쓴 소속이 그 사람의 소속이다. 소속이 맞는 줄은 그 번호로 둔다.
// - 나머지 줄은 소속(같은 기관으로 정리한 이름)끼리 묶고, 가장 큰 묶음이 원래 이름 번호를 갖고 나머지는 새 번호를 받는다.
// - 소속이 없거나 '교수'·'건축사'처럼 기관이 아닌 줄은 원래 번호(없어지면 가장 큰 묶음)로.
// 같은 입력이면 같은 결과(매 수집 뒤에 다시 돌려도 번호가 흔들리지 않음).
import "server-only";
import { createHash } from "node:crypto";
import { q } from "../db";

const PLACEHOLDER = new Set(["미지정", "미정", "미공개", "비공개", "추후공개", "-"]);
const GENERIC = /^(건축사|교수|공무원|위원|전문가|민간|외부|내부|대표|소장|심사위원|심사위원장|예비|예비위원|해당없음|없음|기타|공공건축가|조달청|추후기입|추후공개|미정|건축계획|건축설계|건축|설계|계획|구조|조경|도시계획|공간환경|건축물또는공간환경)$/;
/** 소속 칸에 사람이 아닌 값이 들어간 경우(표 머리·순번·분야·지역 이름만) */
const JUNK = /^(순번|번호|□|○|※|-)|예비심사위원|심사위원$|추후|분야$|^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|진주|창원|청주|전주|포항|구미|김해|목포|여수|순천)$/;
/** 통합·이름이 바뀐 학교 */
const ALIAS: Record<string, string> = { 경상대: "경상국립대", 경남과기대: "경상국립대", 경남과학기술대: "경상국립대", 경상굽립대: "경상국립대", 배제대: "배재대", 가톨린관동대: "가톨릭관동대", 카톨릭관동대: "가톨릭관동대", 관동대: "가톨릭관동대" };
const isE = (no: string) => /^e[0-9a-f]{31}$/.test(no);
const eNo = (key: string) => `e${createHash("md5").update(key).digest("hex").slice(1)}`;
export const baseNo = (name: string) => eNo(`eais:${name}`);

/** 소속을 '같은 기관' 단위로 정리: 띄어쓰기·법인 표기·직위를 빼고, 대학은 'OO대', 관공서는 'OO시/도/군/구' */
export function orgKey(org: string | null): string | null {
  if (!org) return null;
  org = org.replace(/공공건축가\(([^)]*)\)/, "$1").replace(/\((?:예비)?심사[^)]*\)|\(조달청[^)]*\)|\(대구\)|\(서울\)/g, "");
  const raw = org.replace(/\s+/g, "");
  if (JUNK.test(raw) || /^(건축|설계|계획|구조|조경|도시)[가-힣]*[,·]/.test(raw)) return null;
  let s = org
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, (m) => (/주|유|사|재/.test(m) && m.length <= 4 ? "" : m))
    .replace(/\s+/g, "")
    .replace(/㈜|주식회사|유한회사|사단법인|재단법인|\(주\)|\(유\)|\(사\)|\(재\)/g, "");
  s = s.replace(/(명예|겸임|객원|초빙|석좌|부|조)?교수$|대표(이사)?$|소장$|이사$|건축사$|팀장$|과장$|부장$|원장$|본부장$|실장$|센터장$|단장$|국장$|처장$|차장$|주무관$|사무관$|위원$/, "");
  const uni = s.match(/^(.*?)(?:대학교|대학원대학|대학)/) ?? s.match(/^(.{1,8}?)대(?=건축|공과|공대|학과|교수|도시|환경|미술|디자인|$)/);
  if (uni && uni[1].length >= 1) {
    s = `${uni[1].replace(/(국립|사립)/, "").replace(/과학기술$/, "과기")}대`;
    s = ALIAS[s] ?? s;
  }
  else {
    const gov = s.match(/^(.{1,8}?(?:특별자치시|특별자치도|특별시|광역시|도|시|군|구))(?:청|교육청|의회)?(?=.*(?:과|국|실|청|단|원|센터|사업소|본부)|$)/);
    if (gov && /청|과$|국$|실$|단$|사업소|본부/.test(s)) s = gov[1] + (/교육청/.test(s) ? "교육청" : "");
    else s = s.replace(/(종합)?건축사사무소|건축사무소|건축연구소|건축$/g, "");
  }
  s = s.slice(0, 14);
  return s.length >= 2 && !GENERIC.test(s) ? s : null;
}
const same = (a: string, b: string) => a === b || (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a)));

interface Row {
  cid: string;
  no: string;
  name: string;
  org: string | null;
  source: string;
}

/** 이름 하나의 줄들 → 줄마다 새 번호 */
function splitName(name: string, rows: Row[]): Map<Row, string> {
  const out = new Map<Row, string>();
  // 1) 건축HUB 번호를 가진 사람들(앵커): 건축HUB 공모 줄의 소속, 없으면 그 번호 줄 전체의 소속
  const anchors = new Map<string, Set<string>>();
  for (const r of rows) if (!isE(r.no) && !anchors.has(r.no)) anchors.set(r.no, new Set());
  for (const [no, keys] of anchors) {
    const own = rows.filter((r) => r.no === no);
    const hubRows = own.filter((r) => r.source === "hub");
    for (const r of hubRows.length ? hubRows : own) {
      const k = orgKey(r.org);
      if (k) keys.add(k);
    }
  }
  const anchorFor = (k: string) => {
    const hit = [...anchors].filter(([, ks]) => [...ks].some((x) => same(x, k)));
    if (!hit.length) return null;
    hit.sort((a, b) => rows.filter((r) => r.no === b[0]).length - rows.filter((r) => r.no === a[0]).length || (a[0] < b[0] ? -1 : 1));
    return hit[0][0];
  };
  // 2) 소속 있는 줄: 앵커와 맞으면 앵커로, 아니면 소속 묶음으로
  const groups: { keys: string[]; rows: Row[] }[] = [];
  const pending: Row[] = [];
  for (const r of rows) {
    const k = orgKey(r.org);
    if (!k) {
      pending.push(r);
      continue;
    }
    const a = anchorFor(k);
    if (a) {
      out.set(r, a);
      continue;
    }
    let g = groups.find((x) => x.keys.some((y) => same(y, k)));
    if (!g) groups.push((g = { keys: [], rows: [] }));
    if (!g.keys.includes(k)) g.keys.push(k);
    g.rows.push(r);
  }
  // 묶음끼리 다시 합치기(나중에 들어온 소속이 두 묶음을 잇는 경우)
  for (let i = 0; i < groups.length; i++)
    for (let j = groups.length - 1; j > i; j--)
      if (groups[i].keys.some((a) => groups[j].keys.some((b) => same(a, b)))) {
        groups[i].keys.push(...groups[j].keys);
        groups[i].rows.push(...groups[j].rows);
        groups.splice(j, 1);
      }
  // 한 번만 나온 소속 묶음은 오타·표 읽기 잘못이 많아 따로 사람으로 세지 않는다(소속 없는 줄처럼 처리)
  for (let i = groups.length - 1; i >= 0; i--)
    if (new Set(groups[i].rows.map((r) => r.cid)).size < 2) {
      pending.push(...groups[i].rows);
      groups.splice(i, 1);
    }
  // 3) 번호: 앵커가 없으면 가장 큰 묶음이 원래 이름 번호, 나머지는 '이름|대표 소속'으로 새 번호
  groups.sort((a, b) => b.rows.length - a.rows.length || (a.keys[0] < b.keys[0] ? -1 : 1));
  const base = baseNo(name);
  groups.forEach((g, i) => {
    const no = i === 0 && !anchors.size ? base : eNo(`eais:${name}|${[...g.keys].sort()[0]}`);
    for (const r of g.rows) out.set(r, no);
  });
  // 4) 소속 없는 줄: 원래 번호가 아직 쓰이면 그대로, 아니면 가장 큰 사람에게
  const used = new Map<string, number>();
  for (const v of out.values()) used.set(v, (used.get(v) ?? 0) + 1);
  const biggest = [...used].sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const r of pending) out.set(r, used.has(r.no) || !biggest ? r.no : biggest);
  return out;
}

/**
 * apply=false: 바꿀 계획만 세어 돌려준다(표본 포함). apply=true: competition_jurors.judge_no 를 바꾼다.
 * sampleNames: 표본으로 보여 줄 이름(없으면 소속 종류가 많은 이름 상위)
 */
export async function splitJurors(apply = false, sampleNames: string[] = []) {
  const all = await q<Row>(
    `SELECT j.competition_id::text AS cid, j.judge_no AS no, j.name, j.org, c.source
       FROM competition_jurors j JOIN competitions c ON c.id = j.competition_id`,
  );
  const byName = new Map<string, Row[]>();
  for (const r of all) {
    const nm = r.name.replace(/\s+/g, "");
    if (!nm || PLACEHOLDER.has(nm)) continue;
    (byName.get(nm) ?? byName.set(nm, []).get(nm)!).push(r);
  }
  const changes: { cid: string; from: string; to: string }[] = [];
  const before = new Set(all.map((r) => r.no));
  const after = new Set<string>();
  const multi: { name: string; people: number }[] = [];
  const samples: Record<string, { no: string; rows: number; orgs: string[] }[]> = {};
  for (const [name, rows] of byName) {
    const plan = splitName(name, rows);
    const people = new Map<string, Row[]>();
    for (const r of rows) {
      const to = plan.get(r) ?? r.no;
      after.add(to);
      (people.get(to) ?? people.set(to, []).get(to)!).push(r);
      if (to !== r.no) changes.push({ cid: r.cid, from: r.no, to });
    }
    if (people.size > 1) multi.push({ name, people: people.size });
    if (sampleNames.includes(name)) {
      samples[name] = [...people].map(([no, rs]) => ({
        no,
        rows: rs.length,
        orgs: [...new Set(rs.map((r) => r.org).filter(Boolean) as string[])].slice(0, 6),
      }));
    }
  }
  for (const r of all) if (!byName.has(r.name.replace(/\s+/g, "")) || PLACEHOLDER.has(r.name.replace(/\s+/g, ""))) after.add(r.no);
  multi.sort((a, b) => b.people - a.people);
  let applied = 0;
  if (apply && changes.length) {
    // 같은 공모 안에서 번호가 겹치면(기본키) 그 줄은 건너뛴다
    for (let i = 0; i < changes.length; i += 2000) {
      const part = changes.slice(i, i + 2000);
      const res = await q(
        `UPDATE competition_jurors j SET judge_no = v.t
           FROM unnest($1::bigint[], $2::text[], $3::text[]) AS v(c, f, t)
          WHERE j.competition_id = v.c AND j.judge_no = v.f
            AND NOT EXISTS (SELECT 1 FROM competition_jurors x WHERE x.competition_id = v.c AND x.judge_no = v.t)
          RETURNING 1`,
        [part.map((c) => c.cid), part.map((c) => c.from), part.map((c) => c.to)],
      );
      applied += res.length;
    }
  }
  return {
    rows: all.length,
    jurorsBefore: before.size,
    jurorsAfter: after.size,
    namesSplit: multi.length,
    changes: changes.length,
    applied,
    topSplit: multi.slice(0, 15),
    samples,
  };
}
