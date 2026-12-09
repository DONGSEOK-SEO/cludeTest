// 프로젝트 서울(서울시 공모) 접속 확인. DB를 쓰지 않는다.
// npx tsx --conditions=react-server scripts/check-seoul.ts [공모번호…]
import { SeoulClient } from "../lib/server/competitions/seoul";

async function main() {
  const c = new SeoulClient();
  const list = await c.list(100);
  const steps: Record<string, number> = {};
  for (const i of list) steps[i.step ?? "?"] = (steps[i.step ?? "?"] ?? 0) + 1;
  console.log(`목록 ${list.length}건`, steps);
  for (const i of list.slice(0, 5)) console.log(" ", i.seq, i.step, i.title, "|", i.org, "|", i.winner ?? "");
  const seqs = process.argv.slice(2).length ? process.argv.slice(2) : ["729", "742", "735", "736"];
  for (const seq of seqs) {
    const d = await c.detail(seq);
    const { schedule, jurors, ...rest } = d;
    console.log(`\n[${seq}]`, rest);
    console.log("  일정", schedule.length, "개:", schedule.map((s) => `${s.name}=${s.date}`).join(" / "));
    console.log("  심사위원", jurors.length, "명:", jurors.map((j) => `${j.name}(${j.org ?? ""})`).join(", "));
  }
  console.log("\n호출", c.calls, "번");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
