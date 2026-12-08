// 설계공모 출처가 지금 이 PC(또는 서버)에서 받아지는지만 확인한다. DB에는 아무것도 쓰지 않는다.
//   npm run check:competitions
// 세움터 진행상태별 건수, 나라장터 API(최근 14일 "설계공모") 건수를 출력한다. 나라장터는 .env.local 의 DATA_GO_KR_KEY가 있을 때만.
import { addDays, splitWindows, todayKst } from "../lib/dates";
import { EAIS_TABS, EaisClient } from "../lib/server/competitions/eais";
import { callAll, str } from "../lib/server/g2b";

async function main() {
  const eais = new EaisClient();
  await eais.open();
  let total = 0;
  for (const tab of EAIS_TABS) {
    const list = await eais.list(tab.stat);
    total += list.length;
    const latest = list.map((x) => x.noticeAt ?? "").sort().at(-1);
    console.log(`세움터 ${tab.stat}: ${list.length}건 (최근 공고 ${latest ?? "-"})`);
    if (tab.stat === "progRegist" && list[0]) console.log("  예:", JSON.stringify({ ...list[0], jurors: list[0].jurors.length }));
  }
  console.log(`세움터 합계 ${total}건, 요청 ${eais.calls}번`);

  if (process.env.DATA_GO_KR_KEY) {
    const today = todayKst();
    let n = 0;
    const titles: string[] = [];
    for (const w of splitWindows(addDays(today, -13), today)) {
      const raw = await callAll("bid", "getBidPblancListInfoServcPPSSrch02", {
        inqryDiv: "1",
        inqryBgnDt: `${w.from}0000`,
        inqryEndDt: `${w.to}2359`,
        bidNtceNm: "설계공모",
      });
      n += raw.length;
      titles.push(...raw.slice(0, 5).map((r) => str(r.bidNtceNm)));
    }
    console.log(`나라장터 API 최근 14일 '설계공모' 공고 ${n}건. 예: ${titles.slice(0, 5).join(" / ")}`);
  } else console.log("나라장터 API: DATA_GO_KR_KEY가 없어 건너뜀");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
