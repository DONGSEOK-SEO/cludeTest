// 세움터 공모 심사위원 소속 읽기 시험. DB는 쓰지 않는다.
//   npm run check:eais-docs            (최근 완료 공모 300건 중 고르게 10건)
//   npm run check:eais-docs -- 20      (20건)
//   npm run check:eais-docs -- 10 dump (소속을 못 찾은 파일은 심사위원 이름 주변 글자를 보여 줌: 읽는 규칙 고칠 때)
// 조달청 대행 공모(첨부 이름에 R26DC… 공고번호)는 명단이 나라장터 '심사 지침'에 있다. .env.local 에 DATA_GO_KR_KEY 가 있으면 그것도 읽는다.
import { EaisClient } from "../lib/server/competitions/eais";
import { docText, orgsForNames, pdfText } from "../lib/server/competitions/docs";
import { download, G2B_NO, g2bFilesByNo, rosterFiles } from "../lib/server/competitions/jobs";

async function main() {
  const n = Math.max(1, Math.min(50, Number(process.argv[2]) || 10));
  const dump = process.argv.includes("dump");
  const hasKey = Boolean(process.env.DATA_GO_KR_KEY?.trim());
  const client = new EaisClient();
  await client.open();
  const pool = (await client.list("finJudgeRegist", 300)).filter((i) => i.jurors.length && i.files.length);
  const step = Math.max(1, Math.floor(pool.length / n));
  const items = pool.filter((_, k) => k % step === 0).slice(0, n);
  let people = 0;
  let withOrg = 0;
  let pps = 0;
  const show = (text: string, names: string[]) => {
    const lines = text.split("\n");
    const at = lines.findIndex((l) => names.some((name) => l.replace(/\s/g, "").includes(name)));
    console.log(`    [글자 보기] 이름 첫 줄 ${at}`);
    if (at >= 0) for (const l of lines.slice(Math.max(0, at - 4), at + 12)) console.log(`    | ${l.slice(0, 160)}`);
  };
  for (const it of items) {
    console.log(`\n■ ${it.noticeAt?.slice(0, 10)} ${it.org ?? ""} / ${it.title} (심사위원 ${it.jurors.length}명)`);
    let found = it.jurors.map((name) => ({ name, org: null as string | null, reserve: false }));
    const merge = (label: string, text: string | null, ms: number) => {
      if (!text) return console.log(`  - ${label}: 글자 못 읽음`);
      const read = orgsForNames(text, it.jurors);
      console.log(`  - ${label}: 글자 ${text.length}자, ${ms}ms, 소속 찾음 ${read.filter((j) => j.org).length}명`);
      found = found.map((j, k) => (j.org ? j : read[k].org ? read[k] : j));
      if (dump && !read.some((j) => j.org)) show(text, it.jurors);
    };
    let ppsNo: string | null = null;
    for (const id of it.files) {
      if (found.every((j) => j.org)) break;
      const t0 = Date.now();
      try {
        const f = await client.file(id);
        if (!f) continue;
        ppsNo ??= f.name.match(G2B_NO)?.[0] ?? null;
        merge(`세움터 ${f.name}`, f.buf.subarray(0, 4).toString() === "%PDF" ? await pdfText(f.buf) : docText(f.name, f.buf), Date.now() - t0);
      } catch (e) {
        console.log(`  - 세움터 첨부 읽기 실패: ${(e as Error).message}`);
      }
    }
    if (ppsNo) {
      pps++;
      if (!hasKey) console.log(`  * 조달청 대행 공모(${ppsNo}): 명단은 나라장터 심사 지침에 있음. DATA_GO_KR_KEY 가 없어 건너뜀`);
      else if (!found.every((j) => j.org)) {
        for (const f of rosterFiles(await g2bFilesByNo(ppsNo)).slice(0, 3)) {
          if (found.every((j) => j.org)) break;
          const t0 = Date.now();
          try {
            const buf = await download(f.url);
            if (buf) merge(`나라장터 ${f.name}`, /\.pdf$/i.test(f.name) ? await pdfText(buf) : docText(f.name, buf), Date.now() - t0);
          } catch (e) {
            console.log(`  - 나라장터 ${f.name} 읽기 실패: ${(e as Error).message}`);
          }
        }
      }
    }
    for (const j of found) console.log(`    ${j.name}\t${j.org ?? "(못 찾음)"}${j.reserve ? "\t예비" : ""}`);
    people += found.length;
    withOrg += found.filter((j) => j.org).length;
  }
  console.log(`\n합계: ${items.length}건(조달청 대행 ${pps}건), 심사위원 ${people}명 중 소속 찾음 ${withOrg}명`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
