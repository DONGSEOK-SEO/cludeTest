// 나라장터 전용 공모 중 심사위원 명단을 못 찾은 공모의 첨부를 모두 받아 글자를 남기고 왜 못 찾았는지 본다. DB는 읽기만 한다.
//   npx tsx --conditions=react-server --env-file=.env.local scripts/check-g2b-jurors.ts <출력 폴더>
// 출력 폴더에 공모마다 <id>_<n>.txt(첨부 글자)와 summary.json(공모·파일별 글자 수, '심사위원' 낱말 위치, 읽어 낸 명단)을 남긴다.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { q } from "../lib/server/db";
import { docText, extractJurors, pdfText } from "../lib/server/competitions/docs";
import { download } from "../lib/server/competitions/jobs";

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("출력 폴더를 주세요");
  mkdirSync(out, { recursive: true });
  const rows = await q<{ id: string; pbp_no: string; title: string; files: { name: string; url: string }[] | null; notice_date: string | null }>(
    `SELECT c.id, c.pbp_no, c.title, c.files, to_char(c.notice_date, 'YYYY-MM-DD') AS notice_date FROM competitions c
      WHERE c.source = 'g2b' AND c.dup_of IS NULL
        AND NOT EXISTS (SELECT 1 FROM competition_jurors j WHERE j.competition_id = c.id)
      ORDER BY c.notice_date DESC NULLS LAST`,
  );
  console.log(`명단 없는 나라장터 공모 ${rows.length}건`);
  const summary = [];
  for (const r of rows) {
    const files = [];
    for (const [k, f] of (r.files ?? []).entries()) {
      let text: string | null = null;
      let err: string | undefined;
      try {
        const buf = await download(f.url);
        if (!buf) err = "받기 실패";
        else text = /\.pdf$/i.test(f.name) || buf.subarray(0, 4).toString() === "%PDF" ? await pdfText(buf) : docText(f.name, buf);
        if (buf && text == null) err = `읽을 수 없는 형식(${f.name.split(".").pop()})`;
      } catch (e) {
        err = (e as Error).message;
      }
      if (text) writeFileSync(join(out, `${r.id}_${k + 1}.txt`), text);
      const lines = (text ?? "").split(/\r?\n/);
      files.push({
        n: k + 1,
        name: f.name,
        chars: text?.length ?? 0,
        err,
        jurorWordLines: lines.flatMap((l, i) => (/심\s*사\s*위\s*원/.test(l) ? [i] : [])).slice(0, 10),
        jurors: text ? extractJurors(text).map((j) => `${j.name}/${j.org ?? "-"}`) : [],
      });
    }
    summary.push({ id: r.id, no: r.pbp_no, date: r.notice_date, title: r.title, files });
    const best = Math.max(0, ...files.map((f) => f.jurors.length));
    console.log(`${r.id} ${r.notice_date} ${r.title.slice(0, 30)} | 첨부 ${files.length} | 심사위원 낱말 ${files.reduce((s, f) => s + f.jurorWordLines.length, 0)}줄 | 명단 ${best}명`);
  }
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));
  process.exit(0);
}
main();
