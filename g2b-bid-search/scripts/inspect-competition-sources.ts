// 항목 확인용(DB 안 씀): 세움터 원래 행의 항목과, 첨부 공고문 글자에서 개요·일정 부분을 보여 준다.
//   npx tsx scripts/inspect-competition-sources.ts [첨부 .txt 폴더]
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EaisClient } from "../lib/server/competitions/eais";

async function main() {
  const c = new EaisClient();
  await c.open();
  for (const stat of ["progReceipt", "finJudgeRegist"] as const) {
    const rows = await c.listRaw(stat, 3);
    console.log(`\n### 세움터 ${stat} 첫 행 (값 있는 항목만, 담당자 정보 제외)`);
    const r = rows[0] ?? {};
    for (const [k, v] of Object.entries(r)) {
      if (v == null || v === "" || /Charger|Tel|Email|Id$/i.test(k)) continue;
      console.log(`  ${k}: ${String(v).slice(0, 80)}`);
    }
    // 값이 비어 있는 항목 이름도(어떤 항목이 있는지)
    console.log(`  (빈 항목) ${Object.entries(r).filter(([, v]) => v == null || v === "").map(([k]) => k).join(", ")}`);
  }
  const dir = process.argv[2];
  if (!dir) return;
  const KEY = /대지\s*위치|위\s*치|대지\s*면적|연\s*면\s*적|규\s*모|용\s*도|공사비|사업비|설계비|용역비|추정가격|참가\s*등록|등록\s*마감|작품\s*(제출|접수)|제안서\s*제출|공모안\s*제출|심\s*사\s*일|발표\s*심사|당선작\s*발표|결과\s*발표|공모\s*방식|일반\s*공모|제안\s*공모/;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".txt"))) {
    const lines = readFileSync(join(dir, f), "utf8").split(/\r?\n/);
    const hits = lines.map((l, i) => (KEY.test(l) ? i : -1)).filter((i) => i >= 0);
    console.log(`\n=== ${f} (${hits.length}줄 걸림, 앞 25개 줄과 다음 줄)`);
    for (const i of hits.slice(0, 25)) console.log(`  ${i}: ${lines[i].trim().slice(0, 160)}  ⟶ ${(lines[i + 1] ?? "").trim().slice(0, 80)}`);
  }
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
