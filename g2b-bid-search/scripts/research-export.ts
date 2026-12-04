// 빌드톡 사례 조사(case-research 에이전트)용 자료 내보내기. 결과는 CSV(엑셀로 열림, UTF-8 BOM)로 저장한다.
// 인증키·DB 주소는 .env.local 에서 프로그램이 읽을 뿐 화면에 내지 않는다.
//
//   npm run research:didimdol -- --out <파일.csv>
//       사이트 DB에 모아 둔 디딤돌 선정 과제 전체를 내보낸다. (필요: DATABASE_URL)
//   npm run research:ntis -- --q "층간소음" [--from 2020] [--max 3000] --out <파일.csv>
//       NTIS 국가R&D 과제 전체(모든 부처·사업)를 검색어로 끝까지 받아 내보낸다. (필요: NTIS_AUTH_KEY, NTIS에 등록한 이 PC에서만 됨)
//
// NTIS 대외 이용 허용 항목(14개)만 담는다 — 사업자등록번호 등은 받지 않는다.
import fs from "node:fs";
import path from "node:path";
import { q } from "../lib/server/db";
import { searchProjects, type NtisProject } from "../lib/server/didimdol/ntis";

const args = process.argv.slice(2);
const mode = args[0];
function opt(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

const COLS = [
  "project_number", "project_year", "title", "company", "manager", "ministry", "budget_project",
  "bigproject_title", "manage_agency", "period_start", "period_end", "government_funds", "total_funds", "teaser", "ntis_url",
] as const;
const HEAD = ["과제번호", "기준년도", "과제명", "수행기관", "연구책임자", "부처", "사업명", "내역사업명", "전문기관", "시작일", "종료일", "정부연구비", "총연구비", "연구목표요약", "NTIS링크"];

type Row = Partial<Record<(typeof COLS)[number], unknown>>;

const cell = (v: unknown) => {
  const s = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function writeCsv(out: string, rows: Row[]) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const lines = [HEAD.join(","), ...rows.map((r) => COLS.map((c) => cell(r[c])).join(","))];
  fs.writeFileSync(out, "﻿" + lines.join("\r\n"), "utf8");
  console.log(JSON.stringify({ ok: true, out, rows: rows.length }));
}

const ntisUrl = (n: unknown) => `https://www.ntis.go.kr/project/pjtInfo.do?pjtId=${n}`;

async function didimdol(out: string) {
  if (!process.env.DATABASE_URL) throw new Error(".env.local 에 DATABASE_URL 값이 없습니다.");
  const rows = await q<Row>(
    `SELECT project_number, project_year, title, company, manager, ministry, budget_project, bigproject_title,
            manage_agency, period_start, period_end, government_funds, total_funds, teaser
       FROM didimdol_projects ORDER BY project_year DESC NULLS LAST, company`,
  );
  writeCsv(out, rows.map((r) => ({ ...r, ntis_url: ntisUrl(r.project_number) })));
}

async function ntis(query: string, out: string, from: number, max: number) {
  if (!process.env.NTIS_AUTH_KEY) throw new Error(".env.local 에 NTIS_AUTH_KEY 값이 없습니다.");
  const all: NtisProject[] = [];
  let total = 0;
  for (let start = 1; start <= max; start += 300) {
    const r = await searchProjects(query, start, 300);
    total = r.total;
    all.push(...r.items);
    if (r.items.length === 0 || start + 300 > total) break;
  }
  const rows: Row[] = all
    .filter((p) => !from || (p.projectYear ?? 0) >= from)
    .map((p) => ({
      project_number: p.projectNumber, project_year: p.projectYear, title: p.title, company: p.company, manager: p.manager,
      ministry: p.ministry, budget_project: p.budgetProject, bigproject_title: p.bigprojectTitle, manage_agency: p.manageAgency,
      period_start: p.periodStart, period_end: p.periodEnd, government_funds: p.governmentFunds, total_funds: p.totalFunds,
      teaser: p.teaser, ntis_url: ntisUrl(p.projectNumber),
    }));
  console.log(JSON.stringify({ query, totalHits: total, fetched: all.length, keptFromYear: from || null }));
  writeCsv(out, rows);
}

async function main() {
  const out = opt("out");
  if (!out) throw new Error("--out <파일.csv> 를 지정해 주세요.");
  if (mode === "didimdol") return didimdol(out);
  if (mode === "ntis") {
    const query = opt("q");
    if (!query) throw new Error('--q "검색어" 를 지정해 주세요.');
    return ntis(query, out, Number(opt("from") ?? 0), Number(opt("max") ?? 3000));
  }
  throw new Error("모드는 didimdol 또는 ntis 입니다.");
}

// process.exit()로 끊지 않는다(Windows에서 DB 연결 정리 중 오류가 남). 종료 코드만 정한다.
main().then(
  () => {
    process.exitCode = 0;
  },
  (e) => {
    console.error("실패:", (e as Error).message);
    process.exitCode = 1;
  },
);
