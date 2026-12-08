// 건축 설계공모를 이 PC에서 수집해 운영 DB(Neon)에 넣는다. 처음 한 번 전체를 채울 때 쓴다(매일 갱신은 Vercel 예약 실행).
//   npm run collect:competitions
// 필요: .env.local 의 DATABASE_URL
import { runCollect } from "../lib/server/competitions/jobs";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error(".env.local 에 DATABASE_URL 값이 없습니다.");
  const r = await runCollect({ budgetMs: 60 * 60_000, kind: "local", g2bDays: 365, g2bApiDays: 365, fullList: true });
  console.log(JSON.stringify(r, null, 2));
  return r.ok ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
