// 첨부파일(hwp·hwpx) 글자 뽑기 확인용: 폴더 안 파일마다 .txt 를 만들고 "심사위원" 주변을 보여 준다.
//   npx tsx scripts/dump-doc-text.ts <폴더>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { docText } from "../lib/server/competitions/docs";

const dir = process.argv[2];
if (!dir) throw new Error("폴더를 주세요");
for (const f of readdirSync(dir)) {
  if (!/\.hwpx?$/i.test(f)) continue;
  try {
    const t = docText(f, readFileSync(join(dir, f))) ?? "";
    writeFileSync(join(dir, `${f}.txt`), t);
    const flat = t.replace(/[ \t]+/g, " ");
    const hits: number[] = [];
    for (let i = flat.indexOf("심사위원"); i >= 0 && hits.length < 40; i = flat.indexOf("심사위원", i + 4)) hits.push(i);
    console.log(`\n=== ${f} (${t.length}자, 심사위원 ${hits.length}회)`);
    // 이름이 여러 개 보이는 곳(명단)만 보여 준다
    for (const i of hits) {
      const s = flat.slice(i, i + 700);
      const names = s.match(/(?:^|[\s|])[가-힣]{2,4}(?=\s*\|)/g)?.length ?? 0;
      if (names >= 4) console.log(`--- @${i} (칸 ${names})\n${s}`);
    }
  } catch (e) {
    console.log(`\n=== ${f} 오류: ${(e as Error).message}`);
  }
}
