// 세움터 심사위원 소속(첨부 pdf)을 이 PC에서 몰아서 채운다(처음 한 번, 수천 건이라 몇 시간 걸림). 매일 새 공모는 Vercel 예약 실행이 채운다.
//   npm run collect:eais-docs          (최대 3시간)
// 필요: .env.local 의 DATABASE_URL
import { ensureSchema } from "../lib/server/competitions/schema";
import { collectEaisDocs } from "../lib/server/competitions/jobs";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error(".env.local 에 DATABASE_URL 값이 없습니다.");
  await ensureSchema();
  const end = Date.now() + 3 * 3600_000;
  let total = 0;
  for (;;) {
    const r = await collectEaisDocs(end, 200);
    total += r.checked;
    console.log(new Date().toLocaleTimeString("ko-KR"), JSON.stringify(r), `누적 ${total}건`);
    if (!r.checked || Date.now() > end) break;
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
