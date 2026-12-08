// 첨부파일(hwp·hwpx) 확인용(DB 안 씀): 폴더 안 파일마다 글자를 .txt 로 남기고, 읽어 낸 심사위원 명단과 개요·일정을 보여 준다.
//   npx tsx scripts/dump-doc-text.ts <폴더>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { docText, extractInfo, extractJurors } from "../lib/server/competitions/docs";

const dir = process.argv[2];
if (!dir) throw new Error("폴더를 주세요");
for (const f of readdirSync(dir)) {
  if (!/\.hwpx?$/i.test(f)) continue;
  try {
    const t = docText(f, readFileSync(join(dir, f))) ?? "";
    writeFileSync(join(dir, `${f}.txt`), t);
    const js = extractJurors(t);
    console.log(`\n=== ${f} (${t.length}자) 심사위원 ${js.length}명`);
    for (const j of js) console.log(`  ${j.reserve ? "예비 " : ""}${j.name} / ${j.org ?? "-"}`);
    console.log(`  개요·일정: ${JSON.stringify(extractInfo(t))}`);
  } catch (e) {
    console.log(`\n=== ${f} 오류: ${(e as Error).message}`);
  }
}
