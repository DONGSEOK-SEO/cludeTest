// 디딤돌 R&D 선정기업을 이 PC에서 수집해 운영 DB(Neon)에 넣는다.
// NTIS 오픈API는 등록한 IP에서만 받아 주는데, Vercel 서버는 IP가 고정되지 않아 막힌다("접근 허용 IP가 아닙니다").
// 그래서 NTIS에 등록한 PC에서 수집한다. 사이트 화면은 지금처럼 DB에서 읽는다.
//
//   npm run collect:didimdol         바로 수집
//   npm run collect:didimdol:poll    사이트의 [수집] 버튼 요청이 있을 때만 수집(작업 스케줄러가 10분마다 실행)
//
// 필요: .env.local 의 NTIS_AUTH_KEY, DATABASE_URL, CRON_SECRET(poll 모드)
import { collectAll } from "../lib/server/didimdol/jobs";
import { q } from "../lib/server/db";

const SITE = (process.env.SITE_URL || "https://buildtalkweb1.vercel.app").replace(/\/$/, "");
const poll = process.argv.includes("--poll");

function need(...keys: string[]) {
  for (const k of keys) if (!process.env[k]) throw new Error(`.env.local 에 ${k} 값이 없습니다.`);
}

async function admin(path: string, body?: unknown) {
  const res = await fetch(`${SITE}/api/admin/didimdol/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`사이트 ${path} 실패(HTTP ${res.status})`);
  return res.json();
}

const stamp = () => new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });

async function main() {
  need("NTIS_AUTH_KEY", "DATABASE_URL", ...(poll ? ["CRON_SECRET"] : []));
  if (poll) {
    const { claim } = (await admin("claim")) as { claim: boolean };
    if (!claim) return 0; // 요청 없음: 조용히 끝낸다
    console.log(`[${stamp()}] [수집] 요청을 받아 수집을 시작합니다.`);
  }
  // 이미 받은 과제는 갱신만 되므로, 중간에 끊겨도 다시 실행하면 이어서 채워진다.
  let result: Awaited<ReturnType<typeof collectAll>>;
  try {
    result = await collectAll(poll ? "button" : "local", 50 * 60 * 1000);
  } catch (e) {
    result = { ok: false, total: 0, fetched: 0, added: 0, error: (e as Error).message };
  }
  if (poll) await admin("report", { ok: result.ok, fetched: result.fetched, total: result.total, error: result.error });
  const [count] = await q<{ n: string; years: string }>(
    `SELECT count(*) AS n, min(project_year) || '~' || max(project_year) AS years FROM didimdol_projects`,
  ).catch(() => [{ n: "-", years: "-" }]);
  console.log(`[${stamp()}]`, JSON.stringify({ ...result, dbRows: count.n, years: count.years }));
  return result.ok ? 0 : 1;
}

// process.exit()로 끊으면 Windows에서 열린 연결 정리 중 Node가 assertion 오류를 낸다. 종료 코드만 정하고 자연스럽게 끝낸다
// (DB 연결은 idleTimeout 10초 뒤 닫힌다).
main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(`[${stamp()}] 수집 실패:`, (e as Error).message);
    process.exitCode = 1;
  },
);
