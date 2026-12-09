// 세움터 첨부 공고서·지침서(pdf)에서 심사위원 소속을 읽어 보는 시험. DB는 쓰지 않는다.
//   npm run check:eais-docs            (최근 완료 공모 5건)
//   npm run check:eais-docs -- 10      (10건)
//   npm run check:eais-docs -- 10 dump (소속을 못 찾은 파일은 심사위원 이름 주변 글자를 보여 줌: 읽는 규칙 고칠 때)
import { EaisClient } from "../lib/server/competitions/eais";
import { orgsForNames, pdfText } from "../lib/server/competitions/docs";

async function main() {
  const n = Math.max(1, Math.min(50, Number(process.argv[2]) || 5));
  const dump = process.argv.includes("dump");
  const client = new EaisClient();
  await client.open();
  const items = (await client.list("finJudgeRegist", 100)).filter((i) => i.jurors.length && i.files.length).slice(0, n);
  let people = 0;
  let withOrg = 0;
  for (const it of items) {
    console.log(`\n■ ${it.noticeAt?.slice(0, 10)} ${it.title} (심사위원 ${it.jurors.length}명, 첨부 ${it.files.length}개)`);
    let found = it.jurors.map((name) => ({ name, org: null as string | null, reserve: false }));
    for (const id of it.files) {
      if (found.every((j) => j.org)) break;
      const t0 = Date.now();
      try {
        const f = await client.file(id);
        if (!f) continue;
        const text = await pdfText(f.buf);
        const read = orgsForNames(text, it.jurors);
        console.log(`  - ${f.name} ${(f.buf.length / 1024).toFixed(0)}KB, 글자 ${text.length}자, ${Date.now() - t0}ms, 소속 찾음 ${read.filter((j) => j.org).length}명`);
        found = found.map((j, k) => (j.org ? j : read[k].org ? read[k] : j));
        if (dump && !read.some((j) => j.org)) {
          const lines = text.split("\n");
          const at = lines.findIndex((l) => it.jurors.some((name) => l.replace(/\s/g, "").includes(name)));
          const head = lines.findIndex((l) => /심사\s*위원/.test(l) && /명단|구성|위촉/.test(l));
          console.log(`    [글자 보기] 이름 첫 줄 ${at}, '심사위원 명단' 줄 ${head}`);
          for (const k of [...new Set([head, at])].filter((x) => x >= 0)) {
            for (const l of lines.slice(Math.max(0, k - 3), k + 14)) console.log(`    | ${l.slice(0, 160)}`);
            console.log("    ----");
          }
        }
      } catch (e) {
        console.log(`  - 첨부 ${id.slice(0, 8)}… 읽기 실패: ${(e as Error).message}`);
      }
    }
    for (const j of found) console.log(`    ${j.name}\t${j.org ?? "(못 찾음)"}${j.reserve ? "\t예비" : ""}`);
    people += found.length;
    withOrg += found.filter((j) => j.org).length;
  }
  console.log(`\n합계: ${items.length}건, 심사위원 ${people}명 중 소속 찾음 ${withOrg}명`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
