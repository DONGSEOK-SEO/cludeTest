// 세움터 공고 상세(심사위원 소속·2등 이하 입상작) 받기 시험. DB를 쓰지 않는다.
// npm run check:eais-detail [건수]
import { EaisClient, eaisDetail } from "../lib/server/competitions/eais";

async function main() {
  const n = Number(process.argv[2] ?? 10);
  const client = new EaisClient();
  await client.open();
  const list = (await client.listRaw("finJudgeRegist", n)).slice(0, n);
  let withPrize = 0;
  for (const r of list) {
    const d = await eaisDetail(client, String(r.pssrpPblancSeqno));
    const extra = d.prizes.filter((p) => !p.award.startsWith("당선"));
    if (extra.length) withPrize++;
    console.log(`${String(r.pssrpPblancNm).slice(0, 30)} | 위원 ${d.jurors.length}명(소속 ${d.jurors.filter((j) => j.org).length}) | ${d.prizes.map((p) => `${p.award}:${p.company}`).join(" / ")}`);
  }
  console.log(`\n${list.length}건 중 2등 이하 입상작 있음 ${withPrize}건, 요청 ${client.calls}번`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
