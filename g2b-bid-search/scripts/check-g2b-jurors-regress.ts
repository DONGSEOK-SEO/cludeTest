// 읽기 규칙을 고친 뒤 회귀 확인: 이미 명단이 있는 나라장터 전용 공모의 첨부를 다시 읽어, 저장된 이름과 새 규칙으로 읽은 이름을 비교한다. DB는 읽기만 한다.
//   npx tsx --conditions=react-server --env-file=.env.local scripts/check-g2b-jurors-regress.ts [건수=40]
import { q } from "../lib/server/db";
import { extractJurors, fileText } from "../lib/server/competitions/docs";
import { download } from "../lib/server/competitions/jobs";

async function main() {
  const limit = Number(process.argv[2] ?? 40);
  const rows = await q<{ id: string; files: { name: string; url: string }[] | null; names: string[] }>(
    `SELECT c.id, c.files, array_agg(j.name ORDER BY j.ord) AS names
       FROM competitions c JOIN competition_jurors j ON j.competition_id = c.id
      WHERE c.source = 'g2b' AND c.dup_of IS NULL AND c.files IS NOT NULL
      GROUP BY c.id ORDER BY c.notice_date DESC NULLS LAST LIMIT $1`,
    [limit],
  );
  let same = 0, more = 0, less = 0, none = 0;
  for (const r of rows) {
    let best: string[] = [];
    for (const f of (r.files ?? []).filter((f) => /\.(hwpx?|pdf|zip|xlsx)$/i.test(f.name)).slice(0, 6)) {
      try {
        const buf = await download(f.url);
        const text = buf ? await fileText(f.name, buf) : null;
        const got = text ? extractJurors(text).map((j) => j.name) : [];
        if (got.length > best.length) best = got;
      } catch {
        /* 건너뜀 */
      }
    }
    const old = new Set(r.names);
    const now = new Set(best);
    const missing = [...old].filter((n) => !now.has(n));
    const added = [...now].filter((n) => !old.has(n));
    const tag = !best.length ? "못읽음" : !missing.length && !added.length ? "같음" : missing.length ? "빠짐" : "늘어남";
    if (tag === "같음") same++;
    else if (tag === "늘어남") more++;
    else if (tag === "빠짐") less++;
    else none++;
    console.log(`${r.id} ${tag} 저장 ${old.size} 새로 ${now.size}${missing.length ? ` 빠짐:${missing.join(",")}` : ""}${added.length ? ` 추가:${added.join(",")}` : ""}`);
  }
  console.log(`합계 ${rows.length}건: 같음 ${same}, 늘어남 ${more}, 빠짐 ${less}, 못읽음 ${none}`);
  process.exit(0);
}
main();
