// 건축 설계공모 수집 작업: 매일 예약 실행, 관리용 주소, 이 PC의 수집 스크립트가 같이 쓴다.
// 1) 건축HUB 목록(진행중·완료)을 모두 읽어 새 공모와 진행단계가 바뀐 공모를 찾는다
// 2) 상세(공고정보·일정·심사위원)와 당선작을 받는다. 실행 시간 제한(budgetMs)이 지나면 남은 것은 다음 실행으로 넘긴다
// 3) 건축HUB 입찰정보(나라장터 공고)에서 최근 "설계공모"·"제안공모" 공고를 찾아, 건축HUB에 없는 것만 따로 표시한다
import "server-only";
import { addDays, dash, todayKst } from "../../dates";
import { q } from "../db";
import { HUB_TABS, HubClient, type BpiItem, type HubListItem } from "./hub";
import { ensureSchema } from "./schema";

const sidoOf = (loc: string | null | undefined) => (loc ? loc.trim().split(/\s+/)[0] || null : null);

/** "2026-12-01 09:00 (화) ~ 2026-12-07 16:00 (월)" → 끝 날짜 "2026-12-07 16:00" */
function endOf(date: string | undefined) {
  if (!date) return null;
  const parts = date.split("~");
  return (parts[parts.length - 1] ?? "").replace(/\([^)]*\)/g, "").trim() || null;
}

function fromSchedule(list: { name: string; date: string }[]) {
  const find = (re: RegExp) => list.find((x) => re.test(x.name.replace(/\s/g, "")))?.date;
  return {
    reg_end: endOf(find(/참가등록/)),
    submit_end: endOf(find(/공모안제출|작품접수|작품제출|제안서제출/)),
    announce_date: endOf(find(/당선작발표|결과발표/)),
  };
}

/** 같은 공모인지 비교하려고 공모명에서 흔한 낱말·기호를 뺀 열쇠 */
export function titleKey(t: string) {
  return t
    .replace(/\([^)]*\)|\[[^\]]*\]|「|」|『|』/g, "")
    .replace(/설계공모|제안공모|건축설계|설계용역|공모|공고|건축|설계|용역|사업|공사|신축|건립|조성|재공고|긴급|일반|제안/g, "")
    .replace(/[^0-9A-Za-z가-힣]/g, "");
}

function sameCompetition(a: string, b: string) {
  const ka = titleKey(a);
  const kb = titleKey(b);
  if (ka.length < 4 || kb.length < 4) return false;
  const head = (k: string) => k.slice(0, Math.min(8, k.length));
  return ka.includes(head(kb)) || kb.includes(head(ka));
}

interface Stored {
  id: string;
  step: string | null;
  status: string;
  detail_at: string | null;
  winners_at: string | null;
  has_result: boolean;
}

async function upsertListed(items: HubListItem[]) {
  if (!items.length) return;
  await q(
    `INSERT INTO competitions (source, pbp_no, cycl, title, status, step, has_result)
     SELECT 'hub', t.no, t.cycl, t.title, t.status, t.step, t.res
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::boolean[]) AS t(no, cycl, title, status, step, res)
     ON CONFLICT (source, pbp_no, cycl) DO UPDATE SET
       title = EXCLUDED.title, status = EXCLUDED.status, has_result = competitions.has_result OR EXCLUDED.has_result, fetched_at = now()`,
    [
      items.map((i) => i.pbpNo),
      items.map((i) => String(i.cycl)),
      items.map((i) => i.title),
      items.map((i) => i.status),
      items.map((i) => i.step),
      items.map((i) => i.mode === "I"),
    ],
  );
}

async function fetchDetail(hub: HubClient, id: string, it: HubListItem) {
  const info = await hub.info(it.pbpNo, it.cycl);
  const schedule = await hub.schedule(it.pbpNo, it.cycl);
  const jurors = await hub.jurors(it.pbpNo, it.cycl);
  const sch = fromSchedule(schedule);
  const noticeDate = info.noticeAt?.slice(0, 10);
  await q(
    `UPDATE competitions SET title=$2, method=$3, usage=$4, scale_m2=$5, arch_act=$6, org_name=$7, org_type=$8, dept=$9, location=$10,
            sido=$11, total_cost=$12, construct_cost=$13, design_fee=$14, notice_at=$15, notice_date=$16, reg_end=$17, submit_end=$18,
            review_date=$19, announce_date=$20, step=$21, purpose=$22, schedule=$23, intl=$24, repbp=$25, detail_at=now()
      WHERE id=$1`,
    [
      id, info.title || it.title, info.method, info.usage, info.scale, info.archAct, info.org, info.orgType, info.dept, info.location,
      sidoOf(info.location), info.totalCost, info.constructCost, info.designFee, info.noticeAt,
      noticeDate && /^\d{4}-\d{2}-\d{2}$/.test(noticeDate) ? noticeDate : null, sch.reg_end, sch.submit_end, info.reviewDate,
      sch.announce_date, it.step, info.purpose, JSON.stringify(schedule), info.intl, info.repbp,
    ],
  );
  await q(`DELETE FROM competition_jurors WHERE competition_id = $1`, [id]);
  if (jurors.length) {
    // 같은 사람이 두 번 오면(드묾) 하나만 넣는다
    const uniq = [...new Map(jurors.map((j) => [j.judgeNo, j])).values()];
    await q(
      `INSERT INTO competition_jurors (competition_id, judge_no, name, org, position, reserve, fields, ord)
       SELECT $1, t.no, t.nm, t.org, t.pos, t.rsv, string_to_array(NULLIF(t.flds, ''), '|'), t.ord
         FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::boolean[], $7::text[], $8::int[]) AS t(no, nm, org, pos, rsv, flds, ord)`,
      [
        id,
        uniq.map((j) => j.judgeNo),
        uniq.map((j) => j.name),
        uniq.map((j) => j.org),
        uniq.map((j) => j.position),
        uniq.map((j) => j.reserve),
        uniq.map((j) => j.fields.join("|")),
        uniq.map((_, i) => i),
      ],
    );
  }
  return jurors.length;
}

async function fetchWinners(hub: HubClient, id: string, it: HubListItem) {
  const winners = await hub.winners(it.pbpNo, it.cycl);
  await q(`DELETE FROM competition_winners WHERE competition_id = $1`, [id]);
  const uniq = [...new Map(winners.map((w) => [w.prwinSn, w])).values()];
  if (uniq.length) {
    await q(
      `INSERT INTO competition_winners (competition_id, rank_sn, award, company, designer, is_winner, description)
       SELECT $1, t.sn, t.award, t.company, t.designer, t.win, t.descr
         FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::boolean[], $7::text[]) AS t(sn, award, company, designer, win, descr)`,
      [
        id,
        uniq.map((w) => w.prwinSn),
        uniq.map((w) => w.award),
        uniq.map((w) => w.company),
        uniq.map((w) => w.designer),
        uniq.map((w) => w.isWinner),
        uniq.map((w) => w.description),
      ],
    );
  }
  // 결과가 아직 비어 있으면 다음 실행에서 다시 본다
  await q(`UPDATE competitions SET winners_at = CASE WHEN $2 THEN now() ELSE NULL END, has_result = has_result OR $2 WHERE id = $1`, [
    id,
    uniq.length > 0,
  ]);
  return uniq.length;
}

/** 설계공모 자체가 아닌 공고: 공모 관리(운영) 용역, 취소공고, 행사 운영 용역 */
const NOT_COMPETITION = /관리\s*용역|운영\s*용역|취소\s*공고|축제/;

/** 나라장터 공고(건축HUB 입찰정보) 중 설계공모를 넣고, 건축HUB에 같은 공모가 있으면 중복으로 표시한다 */
async function collectG2b(hub: HubClient, days: number) {
  const today = todayKst();
  const from = dash(addDays(today, -days));
  const to = dash(today);
  const found = new Map<string, BpiItem>();
  for (const kw of ["설계공모", "제안공모"]) {
    for (const it of await hub.searchBpi(kw, from, to)) {
      if (!/설계\s*공모|제안\s*공모/.test(it.title) || NOT_COMPETITION.test(it.title)) continue;
      const cur = found.get(it.no);
      if (!cur || it.ord > cur.ord) found.set(it.no, it);
    }
  }
  const items = [...found.values()];
  if (items.length) {
    const todayIso = dash(today);
    await q(
      `INSERT INTO competitions (source, pbp_no, cycl, title, org_name, location, sido, construct_cost, notice_at, notice_date, submit_end, status)
       SELECT 'g2b', t.no, t.ord, t.title, t.org, t.loc, t.sido, t.price, t.post, t.post::date, t.close, t.status
         FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::bigint[], $8::text[], $9::text[], $10::text[])
              AS t(no, ord, title, org, loc, sido, price, post, close, status)
       ON CONFLICT (source, pbp_no, cycl) DO UPDATE SET title=EXCLUDED.title, org_name=EXCLUDED.org_name, location=EXCLUDED.location,
         sido=EXCLUDED.sido, construct_cost=EXCLUDED.construct_cost, submit_end=EXCLUDED.submit_end, status=EXCLUDED.status, fetched_at=now()`,
      [
        items.map((i) => i.no),
        items.map((i) => i.ord),
        items.map((i) => i.title),
        items.map((i) => i.org),
        items.map((i) => i.location),
        items.map((i) => sidoOf(i.location)),
        items.map((i) => i.price),
        items.map((i) => i.postDate),
        items.map((i) => i.closeDate),
        items.map((i) => (i.closeDate && i.closeDate >= todayIso ? "ongoing" : "done")),
      ],
    );
    // 정정공고로 차수가 바뀌면 예전 차수 행은 지운다
    await q(
      `DELETE FROM competitions c USING competitions n
        WHERE c.source='g2b' AND n.source='g2b' AND c.pbp_no = n.pbp_no AND c.cycl < n.cycl`,
    );
  }
  await q(`DELETE FROM competitions WHERE source='g2b' AND title ~ $1`, [NOT_COMPETITION.source]);
  // 중복 표시
  // 1) 같은 기관이 같은 공모를 공고번호를 바꿔 다시 낸 것(재공고·수정공고): 가장 최근 것만 남긴다
  // 2) 남은 것 중 건축HUB에 같은 공모(공고일 60일 안쪽, 이름이 같음)가 있으면 건축HUB 쪽만 보인다
  const g2b = await q<{ id: string; title: string; org_name: string | null; notice_date: string | null }>(
    `SELECT id, title, org_name, to_char(notice_date, 'YYYY-MM-DD') AS notice_date FROM competitions WHERE source='g2b'
      ORDER BY notice_date DESC NULLS LAST, id DESC`,
  );
  const hubRows = await q<{ id: string; title: string; notice_date: string | null }>(
    `SELECT id, title, to_char(notice_date, 'YYYY-MM-DD') AS notice_date FROM competitions WHERE source='hub'`,
  );
  const keeper = new Map<string, string>();
  let linked = 0;
  let repeated = 0;
  for (const g of g2b) {
    const key = `${g.org_name ?? ""}|${titleKey(g.title)}`;
    let target: string | null = keeper.get(key) ?? null;
    if (target) repeated++;
    else {
      keeper.set(key, g.id);
      const near = hubRows.filter((h) => {
        if (!h.notice_date || !g.notice_date) return true;
        return Math.abs(new Date(h.notice_date).getTime() - new Date(g.notice_date).getTime()) <= 60 * 86400_000;
      });
      target = near.find((h) => sameCompetition(h.title, g.title))?.id ?? null;
      if (target) linked++;
    }
    await q(`UPDATE competitions SET dup_of = $2 WHERE id = $1 AND dup_of IS DISTINCT FROM $2`, [g.id, target]);
  }
  return { searched: items.length, inHub: linked, repeated, g2bOnly: g2b.length - linked - repeated };
}

/**
 * 수집 한 번.
 * - budgetMs: 이 시간이 지나면 남은 상세 수집은 다음 실행으로 넘긴다(Vercel 함수 제한 300초)
 * - refreshHours: 진행중 공모의 상세를 다시 받는 간격(일정·심사위원이 바뀔 수 있음)
 */
export async function runCollect({ budgetMs = 230_000, kind = "daily", refreshHours = 72, g2bDays = 90, fullList = false } = {}) {
  const started = Date.now();
  await ensureSchema();
  const [run] = await q<{ id: string }>(`INSERT INTO competition_collect_runs (kind) VALUES ($1) RETURNING id`, [kind]);
  const hub = new HubClient();
  const summary: Record<string, unknown> = {};
  let ok = true;
  try {
    await hub.open();
    const stored = new Map(
      (
        await q<Stored & { pbp_no: string; cycl: string }>(
          `SELECT id, pbp_no, cycl, step, status, detail_at::text, winners_at::text, has_result FROM competitions WHERE source='hub'`,
        )
      ).map((r) => [`${r.pbp_no}|${r.cycl}`, r]),
    );
    // 이미 다 받은 공모(진행단계 그대로, 상세·당선작 있음)만 나오는 쪽이면 완료 목록은 더 넘기지 않는다(최신순 목록)
    const known = (it: HubListItem) => {
      const s = stored.get(`${it.pbpNo}|${it.cycl}`);
      return Boolean(s?.detail_at && s.step === it.step && (it.mode !== "I" || s.winners_at));
    };
    // 1) 목록
    const listed = new Map<string, HubListItem>();
    const perTab: Record<string, number> = {};
    for (const tab of HUB_TABS) {
      const stop = fullList || tab.status === "ongoing" ? undefined : (page: HubListItem[]) => page.every(known);
      const items = await hub.listAll(tab, stop);
      perTab[`tab${tab.tabNo}`] = items.length;
      for (const it of items) listed.set(`${it.pbpNo}|${it.cycl}`, it);
    }
    summary.listed = { ...perTab, total: listed.size };
    if (!listed.size) throw new Error("건축HUB 목록이 비어 있습니다(화면 구조가 바뀌었을 수 있음).");
    const items = [...listed.values()];
    await upsertListed(items);
    const ids = new Map(
      (await q<{ id: string; pbp_no: string; cycl: string }>(`SELECT id, pbp_no, cycl FROM competitions WHERE source='hub'`)).map((r) => [
        `${r.pbp_no}|${r.cycl}`,
        r.id,
      ]),
    );

    // 2) 상세가 필요한 것: 처음 보는 것 → 진행단계가 바뀐 것 → 진행중인데 오래된 것
    const stale = (at: string | null) => !at || Date.now() - new Date(at).getTime() > refreshHours * 3600_000;
    const rank = (it: HubListItem) => {
      const s = stored.get(`${it.pbpNo}|${it.cycl}`);
      if (!s || !s.detail_at) return 0;
      if (s.step !== it.step) return 1;
      if (it.status === "ongoing" && stale(s.detail_at)) return 2;
      return 9;
    };
    const detailQueue = items.filter((it) => rank(it) < 9).sort((a, b) => rank(a) - rank(b));
    const winnerQueue = items.filter((it) => {
      const s = stored.get(`${it.pbpNo}|${it.cycl}`);
      return it.mode === "I" && (!s?.winners_at || s.step !== it.step);
    });
    let details = 0;
    let jurorRows = 0;
    let winnerSets = 0;
    const errors: string[] = [];
    const timeLeft = () => budgetMs - (Date.now() - started);
    for (const it of detailQueue) {
      if (timeLeft() < 8_000) break;
      try {
        jurorRows += await fetchDetail(hub, ids.get(`${it.pbpNo}|${it.cycl}`)!, it);
        details++;
      } catch (e) {
        errors.push(`${it.pbpNo}: ${(e as Error).message}`);
      }
    }
    for (const it of winnerQueue) {
      if (timeLeft() < 5_000) break;
      try {
        if ((await fetchWinners(hub, ids.get(`${it.pbpNo}|${it.cycl}`)!, it)) > 0) winnerSets++;
      } catch (e) {
        errors.push(`${it.pbpNo} 당선작: ${(e as Error).message}`);
      }
    }
    summary.details = { done: details, queued: detailQueue.length, jurorRows };
    summary.winners = { done: winnerSets, queued: winnerQueue.length };
    if (errors.length) {
      ok = false;
      summary.errors = errors.slice(0, 20);
    }

    // 3) 나라장터 공고 (남은 시간이 있을 때)
    if (timeLeft() > 25_000) {
      try {
        summary.g2b = await collectG2b(hub, g2bDays);
      } catch (e) {
        ok = false;
        summary.g2b = { error: (e as Error).message };
      }
    } else summary.g2b = { skipped: "시간 부족" };
    const remaining = detailQueue.length - details + Math.max(0, winnerQueue.length - winnerSets);
    summary.remaining = remaining;
  } catch (e) {
    ok = false;
    summary.error = (e as Error).message;
  }
  summary.calls = hub.calls;
  summary.seconds = Math.round((Date.now() - started) / 1000);
  await q(`UPDATE competition_collect_runs SET finished_at = now(), ok = $2, summary = $3 WHERE id = $1`, [run.id, ok, JSON.stringify(summary)]);
  return { ok, ...summary };
}
