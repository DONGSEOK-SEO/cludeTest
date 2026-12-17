// 건축 설계공모 수집 작업: 매일 예약 실행, 관리용 주소, 이 PC의 수집 스크립트가 같이 쓴다.
// 1) 건축HUB 목록(진행중·완료)을 모두 읽어 새 공모와 진행단계가 바뀐 공모를 찾는다
// 2) 상세(공고정보·일정·심사위원)와 당선작을 받는다. 실행 시간 제한(budgetMs)이 지나면 남은 것은 다음 실행으로 넘긴다
// 3) 세움터 공공건축 설계공모 전체 목록(진행상태 4가지)을 받는다
// 4) 나라장터 공고: 건축HUB 입찰정보(건축 업종만) + 조달청 입찰공고 API(모든 용역, 낙찰방법이 설계공모이거나 공고명이 설계공모인 공고)
// 5) 같은 공모가 여러 출처에 있으면 건축HUB > 세움터 > 나라장터 순으로 하나만 보이게 한다(dup_of)
import "server-only";
import { createHash } from "node:crypto";
import { archActFromText } from "./archAct";
import { fillArchitectOffices } from "./architects";
import { splitJurors } from "./jurorSplit";
import { extractInfo, extractJurors, fileText, orgsForNames, usageFromTitle, type DocInfo, type DocJuror } from "./docs";
import { addDays, dash, normDateTime, splitWindows, todayKst } from "../../dates";
import { regionOf } from "../../region";
import { q } from "../db";
import { callAll, callPage, str, num as g2bNum } from "../g2b";
import { EAIS_TABS, EaisClient, eaisDetail, eaisFileUrl, USAGE, type EaisItem } from "./eais";
import { HUB_TABS, HubClient, type BpiItem, type HubListItem } from "./hub";
import { collectHubOpinions, collectHubResults } from "./hubResults";
import { ensureEntrants } from "./entrantsSchema";
import { SeoulClient, seoulDetailUrl } from "./seoul";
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

/** 공고명 비교용 느슨한 열쇠: 학교급 줄임말·흔한 사업 수식어를 맞춰 "진광중학교 … 그린스마트 미래학교 개축"과 "진광중 … 개축공사"가 같아지게 한다 */
export function looseKey(t: string) {
  return titleKey(
    t
      .replace(/&middot;/g, "·")
      .replace(/초등학교/g, "초")
      .replace(/중학교/g, "중")
      .replace(/고등학교/g, "고")
      .replace(/여자/g, "여")
      .replace(/그린\s*스마트|미래\s*학교|공간\s*재\s*구조화|기본\s*및\s*실시|증\s*개축|증축|개축|리모델링|대수선|세부|기본|실시/g, ""),
  );
}

function trigrams(k: string) {
  const s = new Set<string>();
  for (let i = 0; i + 3 <= k.length; i++) s.add(k.slice(i, i + 3));
  return s;
}

/** 두 느슨한 열쇠가 같은 공모인가: 앞 2글자(보통 지역·학교 이름)가 같고, 짧은 쪽 3글자 조각의 75% 이상이 겹침 */
function looseSame(a: { lk: string; tg: Set<string> }, b: { lk: string; tg: Set<string> }) {
  if (a.lk.length < 4 || b.lk.length < 4 || a.lk.slice(0, 2) !== b.lk.slice(0, 2)) return false;
  let c = 0;
  for (const x of a.tg) if (b.tg.has(x)) c++;
  return c >= 3 && c / Math.min(a.tg.size, b.tg.size) >= 0.75;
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
        // 공동응모 사무소는 대표 업체 뒤에 ", "로 붙인다(건축가 집계 FIRMS가 나눠 센다)
        uniq.map((w) => [w.company, ...w.partners].filter(Boolean).join(", ") || null),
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

/** 설계공모 자체가 아닌 공고: 공모 관리(운영·위탁) 용역, 취소공고, 행사 운영 용역, 공모 심사·운영 대행, 전산 유지보수 제안공모 */
const NOT_COMPETITION = /관리\s*용역|운영\s*용역|취소\s*공고|축제|운영\s*대행|심사\s*대행|운영\s*위탁|관리\s*위탁|유지\s*[·및]?\s*보수|전산\s*(?:경영|관리|시스템)|소프트웨어|행사\s*대행|용역\s*사업자\s*선정|만족도\s*조사|연구\s*과제|총괄\s*대행|지침\s*수립|설계\s*공모\s*관리/; // 끝 두 개: 스코어러 비교(2026-12-11)에서 찾은 건축 설계공모가 아닌 공고
/** 공고명만으로 인정할 때: "제안공모"는 전산·용역 제안서 공모에도 쓰여서 건축 낱말이 같이 있어야 한다 */
const isCompetitionTitle = (t: string) => /설계\s*공모/.test(t) || (/제안\s*공모/.test(t) && /설계|건축|건립|신축|증축|개축|리모델링|센터|청사|학교|시설/.test(t));

const SIDO_FULL: Record<string, string> = {
  서울: "서울특별시",
  부산: "부산광역시",
  대구: "대구광역시",
  인천: "인천광역시",
  광주: "광주광역시",
  전남광주: "전남광주통합특별시",
  대전: "대전광역시",
  울산: "울산광역시",
  세종: "세종특별자치시",
  경기: "경기도",
  강원: "강원특별자치도",
  충북: "충청북도",
  충남: "충청남도",
  전북: "전북특별자치도",
  전남: "전라남도",
  경북: "경상북도",
  경남: "경상남도",
  제주: "제주특별자치도",
};

type G2bItem = BpiItem & { files?: { name: string; url: string }[]; method?: string | null };

async function upsertG2b(items: G2bItem[]) {
  if (!items.length) return;
  const todayIso = dash(todayKst());
  await q(
    // 추정가격(presmptPrce)은 설계 용역의 값이라 설계비 칸에(공고문에서 읽은 부가세 포함 설계비가 있으면 그것을 둔다).
    // 공고문을 읽은 행(detail_at)은 제출 마감·진행상태를 공고문 값으로 두고, 나라장터 목록 값으로 덮지 않는다
    `INSERT INTO competitions (source, pbp_no, cycl, title, org_name, location, sido, design_fee, method, notice_at, notice_date, submit_end, status, files)
     SELECT 'g2b', t.no, t.ord, t.title, t.org, t.loc, t.sido, t.price, t.method, t.post, t.post::date, t.close, t.status, t.files::jsonb
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::bigint[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[])
            AS t(no, ord, title, org, loc, sido, price, post, close, status, files, method)
     ON CONFLICT (source, pbp_no, cycl) DO UPDATE SET title=EXCLUDED.title, org_name=COALESCE(EXCLUDED.org_name, competitions.org_name),
       location=COALESCE(competitions.location, EXCLUDED.location), sido=COALESCE(EXCLUDED.sido, competitions.sido),
       design_fee=COALESCE(competitions.design_fee, EXCLUDED.design_fee), method=COALESCE(EXCLUDED.method, competitions.method),
       submit_end=CASE WHEN competitions.detail_at IS NULL THEN EXCLUDED.submit_end ELSE COALESCE(competitions.submit_end, EXCLUDED.submit_end) END,
       status=CASE WHEN competitions.detail_at IS NULL THEN EXCLUDED.status ELSE competitions.status END,
       files=COALESCE(EXCLUDED.files, competitions.files), fetched_at=now()`,
    [
      items.map((i) => i.no),
      items.map((i) => i.ord),
      items.map((i) => i.title),
      items.map((i) => i.org),
      items.map((i) => i.location),
      items.map((i) => (i.location ? sidoOf(i.location) : i.org ? (SIDO_FULL[regionOf(i.org)] ?? null) : null)),
      items.map((i) => i.price),
      items.map((i) => i.postDate),
      items.map((i) => i.closeDate),
      items.map((i) => (i.closeDate && i.closeDate.slice(0, 10) >= todayIso ? "ongoing" : "done")),
      items.map((i) => (i.files?.length ? JSON.stringify(i.files) : null)),
      items.map((i) => i.method ?? null),
    ],
  );
  // 정정공고로 차수가 바뀌면 예전 차수 행은 지운다
  await q(
    `DELETE FROM competitions c USING competitions n
      WHERE c.source='g2b' AND n.source='g2b' AND c.pbp_no = n.pbp_no AND c.cycl < n.cycl`,
  );
}

/** 건축HUB 입찰정보(나라장터 공고 중 건축 업종)에서 설계공모 */
async function collectG2bHub(hub: HubClient, days: number) {
  const today = todayKst();
  const from = dash(addDays(today, -days));
  const to = dash(today);
  const found = new Map<string, BpiItem>();
  for (const kw of ["설계공모", "제안공모"]) {
    for (const it of await hub.searchBpi(kw, from, to)) {
      if (!isCompetitionTitle(it.title) || NOT_COMPETITION.test(it.title)) continue;
      const cur = found.get(it.no);
      if (!cur || it.ord > cur.ord) found.set(it.no, it);
    }
  }
  const items = [...found.values()];
  await upsertG2b(items);
  return items.length;
}

/**
 * 조달청 입찰공고 API(용역 전체, 업종 제한과 상관없이)에서 건축물 설계공모를 찾는다.
 * - 공고명에 "설계" 또는 "공모"가 들어간 용역을 받은 뒤
 * - 낙찰방법이 설계공모(일반설계공모·제안설계공모)이거나, 공고명이 "설계공모"·"제안공모"인 공고만 남긴다.
 * 건축HUB 입찰정보는 건축 업종 공고만 보여 주고, "○○ 건립 설계용역"처럼 공고명에 "공모"가 없는 설계공모도 많아서다.
 * 7일 구간마다 키워드별로 몇 번씩 호출(DATA_GO_KR_KEY 필요, 하루 1,000회 한도와 같이 씀).
 */
async function collectG2bApi(days: number, deadline = Infinity, until?: string) {
  if (!process.env.DATA_GO_KR_KEY?.trim()) return { skipped: "DATA_GO_KR_KEY 없음" };
  const today = until && until < todayKst() ? until : todayKst();
  let reached: string | null = null;
  const found = new Map<string, G2bItem>();
  let calls = 0;
  let stopped = false;
  // 최근 구간부터 받고 구간마다 바로 넣는다(시간이 모자라 끊겨도 받은 만큼은 남는다)
  for (const w of splitWindows(addDays(today, -days), today).reverse()) {
    if (Date.now() > deadline) {
      stopped = true;
      break;
    }
    const before = new Set(found.keys());
    for (const kw of ["설계", "공모"]) {
      calls++;
      const raw = await callAll("bid", "getBidPblancListInfoServcPPSSrch02", {
        inqryDiv: "1",
        inqryBgnDt: `${w.from}0000`,
        inqryEndDt: `${w.to}2359`,
        bidNtceNm: kw,
      });
      for (const r of raw) {
        const title = str(r.bidNtceNm);
        const byMethod = /설계\s*공모/.test(str(r.sucsfbidMthdNm));
        if (!(byMethod || isCompetitionTitle(title)) || NOT_COMPETITION.test(title) || /취소/.test(str(r.ntceKindNm))) continue;
        const files: { name: string; url: string }[] = [];
        for (let k = 1; k <= 10; k++) {
          const url = str(r[`ntceSpecDocUrl${k}`]);
          if (url) files.push({ name: str(r[`ntceSpecFileNm${k}`]) || `첨부파일 ${k}`, url });
        }
        const mthd = str(r.sucsfbidMthdNm);
        const it: G2bItem = {
          files,
          method: /제안\s*설계\s*공모/.test(mthd) ? "제안" : /일반\s*설계\s*공모/.test(mthd) ? "일반" : null,
          no: str(r.bidNtceNo),
          ord: str(r.bidNtceOrd) || "000",
          title,
          location: null,
          org: str(r.dminsttNm) || str(r.ntceInsttNm) || null,
          price: g2bNum(r.presmptPrce),
          postDate: normDateTime(r.bidNtceDt).slice(0, 10) || null,
          closeDate: normDateTime(r.bidClseDt) || null,
        };
        if (!it.no) continue;
        const cur = found.get(it.no);
        if (!cur || it.ord > cur.ord) found.set(it.no, it);
      }
    }
    await upsertG2b([...found.values()].filter((it) => !before.has(it.no)));
    reached = w.from;
  }
  // reached: 여기까지(공고일) 받았음. 끊겼으면 다음 호출에 g2bUntil 을 이 날(YYYYMMDD) 하루 전으로
  return { found: found.size, calls, from: addDays(today, -days), to: today, reached, ...(stopped ? { stopped: "시간 부족, 오래된 구간은 다음에" } : {}) };
}

/** 첨부파일 하나 받기(나라장터 공개 다운로드 주소). 20MB 넘거나 20초 넘으면 버린다 */
export async function download(url: string): Promise<Buffer | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) return null;
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > 20_000_000) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > 20_000_000 ? null : buf;
}

/**
 * 나라장터에서만 나온 설계공모의 상세: 첨부된 공고문·지침서(hwp·hwpx)를 읽어
 * - 심사위원 명단(이름·소속·예비)
 * - 공모 개요(방식·주용도·연면적·예정공사비·예정설계비·대지위치)와 일정(참가등록·제출 마감, 심사일, 결과 발표)
 * 을 채운다. 명단을 제출 마감일에 공개하는 공모도 있어서, 명단을 못 찾은 진행중 공모는 3일마다 다시 본다.
 */
async function collectG2bDocs(deadline: number) {
  const rows = await q<{ id: string; pbp_no: string; files: { name: string; url: string }[]; has_jurors: boolean; recheck: boolean }>(
    `SELECT c.id, c.pbp_no, c.files, EXISTS (SELECT 1 FROM competition_jurors j WHERE j.competition_id = c.id) AS has_jurors,
            c.detail_at IS NOT NULL AS recheck
       FROM competitions c
      WHERE c.source='g2b' AND c.dup_of IS NULL AND c.files IS NOT NULL
        AND (c.detail_at IS NULL OR (c.detail_at < now() - interval '3 days'
             AND NOT EXISTS (SELECT 1 FROM competition_jurors j WHERE j.competition_id = c.id)
             -- 명단을 늦게(제출 마감·심사 뒤 정정공고로) 붙이는 기관이 많아서, 마감이 지난 공모도 심사 뒤 한 달까지 다시 본다(2026-12-14)
             AND (c.status='ongoing' OR COALESCE(c.review_date,
                    CASE WHEN c.submit_end ~ '^\d{4}-\d{2}-\d{2}' THEN substr(c.submit_end, 1, 10)::date + 21 END,
                    c.notice_date + 90) >= current_date - 30))
             -- 사업범위를 읽기 전에 공고문을 읽은 공모는 사업범위만 보러 한 번 더(docs_at으로 한 번만)
             OR (c.arch_act IS NULL AND c.docs_at IS NULL))
      ORDER BY c.notice_date DESC NULLS LAST LIMIT 200`,
  );
  let checked = 0;
  let filled = 0;
  let withInfo = 0;
  let downloads = 0;
  const errors: string[] = [];
  let refreshed = 0;
  for (const r of rows) {
    if (Date.now() > deadline) break;
    // 다시 볼 때는 나라장터 최신 차수(정정공고)의 첨부 목록을 받아 새로 붙은 파일을 먼저 읽는다
    let fresh = new Set<string>();
    if (r.recheck && r.pbp_no) {
      try {
        const latest = await g2bFilesByNo(r.pbp_no);
        const old = new Set(r.files.map((f) => f.name));
        const added = latest.filter((f) => !old.has(f.name));
        if (latest.length) {
          if (added.length) {
            await q(`UPDATE competitions SET files = $2::jsonb WHERE id = $1`, [r.id, JSON.stringify(latest)]);
            refreshed++;
          }
          r.files = latest;
          fresh = new Set(added.map((f) => f.name));
        }
      } catch (e) {
        errors.push(`${r.id} 첨부 목록: ${(e as Error).message}`);
      }
    }
    // 공고문(개요·일정이 모여 있음) → 지침서 → 심사 지침(명단) 순으로, hwp·hwpx만
    // 새로 붙은 파일과 이름에 '명단'이 있는 파일을 먼저
    const rank = (n: string) => (fresh.has(n) || /명단/.test(n) ? -1 : /공고/.test(n) ? 0 : /지침/.test(n) && !/심사/.test(n) ? 1 : 2);
    // pdf도 읽는다(명단이 공모지침서 pdf에만 있는 공모가 있음, 2026-12-10 영광군 군서면). 같은 문서의 hwp가 있으면 pdf는 건너뛴다
    const base = (n: string) => n.replace(/\.(hwpx?|pdf)$/i, "").replace(/\s+/g, "");
    const hwpBases = new Set(r.files.filter((f) => /\.hwpx?$/i.test(f.name)).map((f) => base(f.name)));
    // zip 묶음·xlsx 명단도 읽는다(2026-12-14). 이름에 공고·지침이 없는 첨부뿐이면 읽을 수 있는 첨부를 모두 본다
    const readable = r.files.filter((f) => /\.(hwpx?|pdf|zip|xlsx)$/i.test(f.name)).filter((f) => !/\.pdf$/i.test(f.name) || !hwpBases.has(base(f.name)));
    const named = readable.filter((f) => /공고|지침|심사|명단/.test(f.name) || /\.zip$/i.test(f.name));
    const cands = (named.length ? named : readable).sort((a, b) => rank(a.name) - rank(b.name));
    let jurors: ReturnType<typeof extractJurors> = [];
    const info: DocInfo = {};
    for (const f of cands.slice(0, 5)) {
      if (Date.now() > deadline) break;
      try {
        downloads++;
        const buf = await download(f.url);
        const text = !buf ? null : await fileText(f.name, buf);
        if (!text) continue;
        if (!jurors.length && !r.has_jurors) jurors = extractJurors(text);
        // 먼저 읽은 파일(공고문)의 값이 우선
        for (const [k, v] of Object.entries(extractInfo(text))) if ((info as Record<string, unknown>)[k] == null) (info as Record<string, unknown>)[k] = v;
      } catch (e) {
        errors.push(`${r.id} ${f.name}: ${(e as Error).message}`);
      }
      if ((jurors.length || r.has_jurors) && info.regEnd && info.submitEnd && info.usage && info.designFee) break;
    }
    // 저장 오류(이상한 글자 등) 하나가 전체를 멈추지 않게: 그 공모만 읽은 것으로 표시하고 넘어간다(2026-12-15)
    try {
      if (jurors.length) {
        const idOf = await jurorIds(jurors.map((j) => j.name));
        await q(
          `INSERT INTO competition_jurors (competition_id, judge_no, name, org, reserve, ord)
           SELECT $1, t.no, t.name, t.org, t.res, t.ord FROM unnest($2::text[], $3::text[], $4::text[], $5::boolean[], $6::int[]) AS t(no, name, org, res, ord)
           ON CONFLICT DO NOTHING`,
          [r.id, jurors.map((j) => idOf(j.name)), jurors.map((j) => j.name), jurors.map((j) => j.org), jurors.map((j) => j.reserve), jurors.map((_, i) => i)],
        );
        filled++;
      }
      if (Object.keys(info).length) withInfo++;
      // 공고문 값이 있으면 그것을 쓰고(설계비·제출 마감은 나라장터 목록 값보다 공고문이 정확), 없으면 있던 값 그대로
      await q(
        `UPDATE competitions SET detail_at = now(),
           method = COALESCE(method, $2), usage = COALESCE($3, usage), scale_m2 = COALESCE($4, scale_m2),
           construct_cost = COALESCE($5, construct_cost), design_fee = COALESCE($6, design_fee), location = COALESCE(location, $7),
           reg_end = COALESCE($8, reg_end), submit_end = COALESCE($9, submit_end), review_date = COALESCE($10::date, review_date),
           announce_date = COALESCE($11, announce_date), arch_act = COALESCE(arch_act, $12), docs_at = now(),
           extra = CASE WHEN $13::numeric IS NULL THEN extra ELSE coalesce(extra, '{}'::jsonb) || jsonb_build_object('siteArea', $13::numeric) END,
           status = CASE WHEN COALESCE($9, submit_end) IS NULL THEN status
                         WHEN substr(COALESCE($9, submit_end), 1, 10) >= to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') THEN 'ongoing' ELSE 'done' END
         WHERE id = $1`,
        [
          r.id,
          info.method ?? null,
          info.usage ?? null,
          info.scaleM2 ?? null,
          info.constructCost ?? null,
          info.designFee ?? null,
          info.location ?? null,
          info.regEnd ?? null,
          info.submitEnd ?? null,
          info.reviewDate ?? null,
          info.announceDate ?? null,
          info.archAct ?? null,
          info.siteArea ?? null,
        ],
      );
    } catch (e) {
      errors.push(`${r.id} 저장: ${(e as Error).message}`);
      await q(`UPDATE competitions SET detail_at = now(), docs_at = now() WHERE id = $1`, [r.id]);
    }
    checked++;
  }
  return { checked, jurorsFilled: filled, withInfo, downloads, queued: rows.length, filesRefreshed: refreshed, ...(errors.length ? { errors: errors.slice(0, 5) } : {}) };
}

/** 세움터 심사위원 이름 → 심사위원 번호. 건축HUB에 같은 이름이 한 명뿐이면 그 번호를 써서 심사 이력을 같이 센다 */
async function jurorIds(names: string[]) {
  const rows = await q<{ name: string; judge_no: string; n: string }>(
    `SELECT name, min(judge_no) AS judge_no, count(DISTINCT judge_no) AS n FROM competition_jurors
      WHERE name = ANY($1::text[]) AND judge_no !~ '^e[0-9a-f]{31}$' GROUP BY name`,
    [names],
  );
  const hub = new Map(rows.filter((r) => Number(r.n) === 1).map((r) => [r.name, r.judge_no]));
  return (name: string) => hub.get(name) ?? `e${createHash("md5").update(`eais:${name}`).digest("hex").slice(1)}`;
}

/** 세움터 공공건축 설계공모: 진행상태 4가지 목록을 받아 넣는다 */
async function collectEais() {
  const client = new EaisClient();
  await client.open();
  const items = new Map<string, EaisItem>();
  const perTab: Record<string, number> = {};
  for (const tab of EAIS_TABS) {
    const list = await client.list(tab.stat);
    perTab[tab.stat] = list.length;
    for (const it of list) items.set(it.seq, it);
  }
  const all = [...items.values()];
  if (!all.length) throw new Error("세움터 목록이 비어 있습니다(화면 구조가 바뀌었을 수 있음).");
  const col = <T>(f: (i: EaisItem) => T) => all.map(f);
  const ids = await q<{ id: string; pbp_no: string }>(
    `INSERT INTO competitions (source, pbp_no, cycl, title, method, usage, scale_m2, org_name, org_type, dept, location, sido,
       total_cost, design_fee, notice_at, notice_date, reg_end, submit_end, review_date, announce_date, status, step, has_result,
       intl, repbp, link_url, files, detail_at, winners_at, extra)
     SELECT 'eais', t.seq, '1', t.title, t.method, t.usage, t.scale, t.org, t.otype, t.dept, t.loc, t.sido,
            t.tcost, t.dfee, t.notice, substr(t.notice, 1, 10)::date, t.reg, t.submit, t.review::date, t.ann, t.status, t.stat, t.res,
            t.intl, t.repbp, t.link, t.files::jsonb, now(), CASE WHEN t.res THEN now() END, t.extra::jsonb
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::numeric[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[],
                   $11::bigint[], $12::bigint[], $13::text[], $14::text[], $15::text[], $16::text[], $17::text[], $18::text[], $19::text[],
                   $20::boolean[], $21::boolean[], $22::boolean[], $23::text[], $24::text[], $25::text[])
            AS t(seq, title, method, usage, scale, org, otype, dept, loc, sido, tcost, dfee, notice, reg, submit, review, ann, status, stat,
                 res, intl, repbp, link, files, extra)
     ON CONFLICT (source, pbp_no, cycl) DO UPDATE SET title=EXCLUDED.title, method=EXCLUDED.method, usage=EXCLUDED.usage,
       scale_m2=EXCLUDED.scale_m2, org_name=EXCLUDED.org_name, org_type=EXCLUDED.org_type, dept=EXCLUDED.dept, location=EXCLUDED.location,
       sido=EXCLUDED.sido, total_cost=EXCLUDED.total_cost, design_fee=EXCLUDED.design_fee, notice_at=EXCLUDED.notice_at,
       notice_date=EXCLUDED.notice_date, reg_end=EXCLUDED.reg_end, submit_end=EXCLUDED.submit_end, review_date=EXCLUDED.review_date,
       announce_date=EXCLUDED.announce_date, status=EXCLUDED.status, step=EXCLUDED.step, has_result=EXCLUDED.has_result,
       intl=EXCLUDED.intl, repbp=EXCLUDED.repbp, link_url=EXCLUDED.link_url, files=EXCLUDED.files, detail_at=now(),
       winners_at=CASE WHEN EXCLUDED.has_result THEN now() ELSE competitions.winners_at END, fetched_at=now(),
       extra=coalesce(competitions.extra, '{}'::jsonb) || EXCLUDED.extra
     RETURNING id, pbp_no`,
    [
      col((i) => i.seq),
      col((i) => i.title),
      col((i) => i.method),
      col((i) => i.usage),
      col((i) => i.scale),
      col((i) => i.org),
      col((i) => i.orgType),
      col((i) => i.dept),
      col((i) => i.location),
      col((i) => i.sido),
      col((i) => i.totalCost),
      col((i) => i.designFee),
      col((i) => i.noticeAt),
      col((i) => i.regEnd),
      col((i) => i.submitEnd),
      col((i) => i.reviewDate),
      col((i) => i.announceDate),
      col((i) => i.status),
      col((i) => i.stat),
      col((i) => Boolean(i.winner)),
      col((i) => i.intl),
      col((i) => i.repbp),
      col((i) => i.linkUrl),
      col((i) =>
        i.files.length ? JSON.stringify(i.files.map((id, k) => ({ name: k === 0 ? "공고서.pdf" : "지침서.pdf", url: eaisFileUrl(id) }))) : null,
      ),
      col((i) => JSON.stringify(i.extra)),
    ],
  );
  const idOf = new Map(ids.map((r) => [r.pbp_no, r.id]));
  // 심사위원·당선 업체: 세움터 행 것만 통째로 바꾼다
  const eaisIds = all.map((i) => idOf.get(i.seq)).filter(Boolean) as string[];
  await q(`DELETE FROM competition_jurors WHERE competition_id = ANY($1::bigint[])`, [eaisIds]);
  await q(`DELETE FROM competition_winners WHERE competition_id = ANY($1::bigint[])`, [eaisIds]);
  const idFor = await jurorIds([...new Set(all.flatMap((i) => i.jurors))]);
  const jc: string[] = [];
  const jn: string[] = [];
  const jname: string[] = [];
  const jord: number[] = [];
  for (const it of all) {
    const cid = idOf.get(it.seq);
    if (!cid) continue;
    const seen = new Set<string>();
    it.jurors.forEach((name, ord) => {
      const no = idFor(name);
      if (seen.has(no)) return;
      seen.add(no);
      jc.push(cid);
      jn.push(no);
      jname.push(name);
      jord.push(ord);
    });
  }
  for (let k = 0; k < jc.length; k += 5000) {
    await q(
      `INSERT INTO competition_jurors (competition_id, judge_no, name, ord)
       SELECT t.c, t.no, t.nm, t.ord FROM unnest($1::bigint[], $2::text[], $3::text[], $4::int[]) AS t(c, no, nm, ord)
       ON CONFLICT DO NOTHING`,
      [jc.slice(k, k + 5000), jn.slice(k, k + 5000), jname.slice(k, k + 5000), jord.slice(k, k + 5000)],
    );
  }
  await applyEaisDocJurors(eaisIds);
  const won = all.filter((i) => i.winner && idOf.get(i.seq));
  if (won.length) {
    await q(
      `INSERT INTO competition_winners (competition_id, rank_sn, award, company, is_winner)
       SELECT t.c, 1, t.award, t.company, true FROM unnest($1::bigint[], $2::text[], $3::text[]) AS t(c, award, company)`,
      [won.map((i) => idOf.get(i.seq)), won.map((i) => i.winner!.award ?? "당선작"), won.map((i) => i.winner!.company)],
    );
  }
  await applyEaisDetail(eaisIds);
  return { listed: perTab, total: all.length, jurorRows: jc.length, winners: won.length, calls: client.calls };
}

/**
 * 세움터 공고 상세(eais_detail)를 명단·입상작에 입힌다. 세움터 목록을 다시 넣은 뒤와 상세를 받은 뒤에 부른다.
 *  - 심사위원 소속·직위: 세움터에 기관이 직접 등록한 값이라 공고문 pdf에서 읽은 값보다 앞선다
 *  - 2등 이하 입상작: 순서대로 rank_sn 2, 3 … (당선작이 목록에 없으면 1로)
 */
export async function applyEaisDetail(ids: string[]) {
  if (!ids.length) return;
  await q(
    `UPDATE competition_jurors j SET org = COALESCE(x.org, j.org), position = COALESCE(x.pos, j.position)
       FROM competitions c, jsonb_to_recordset(c.eais_detail->'jurors') AS x(name text, org text, pos text)
      WHERE c.id = ANY($1::bigint[]) AND c.source = 'eais' AND c.eais_detail IS NOT NULL
        AND j.competition_id = c.id AND replace(j.name, ' ', '') = replace(x.name, ' ', '')`,
    [ids],
  );
  await q(
    `INSERT INTO competition_winners (competition_id, rank_sn, award, company, is_winner, description)
     SELECT c.id, CASE WHEN p.e->>'award' LIKE '당선%' THEN 1 ELSE 1 + p.k::int END, p.e->>'award', p.e->>'company', p.e->>'award' LIKE '당선%', p.e->>'work'
       FROM competitions c, jsonb_array_elements(c.eais_detail->'prizes') WITH ORDINALITY AS p(e, k)
      WHERE c.id = ANY($1::bigint[]) AND c.source = 'eais' AND c.eais_detail IS NOT NULL
     ON CONFLICT (competition_id, rank_sn) DO NOTHING`,
    [ids],
  );
}

/**
 * 세움터 공고 상세(심사위원 소속, 2등 이하 입상작)를 받는다. 공고마다 요청 2번.
 * 처음 보는 공고부터(최근 공고 먼저), 진행중·결과 전 공고는 3일마다 다시 본다. 남은 시간만큼, 못 한 것은 다음 실행에서.
 */
export async function collectEaisDetail(deadline: number, limit = 2000) {
  const rows = await q<{ id: string; pbp_no: string }>(
    `SELECT c.id, c.pbp_no FROM competitions c
      WHERE c.source = 'eais'
        AND (c.eais_detail_at IS NULL OR (c.eais_detail_at < now() - interval '3 days'
             AND (c.status = 'ongoing' OR NOT EXISTS (SELECT 1 FROM competition_winners w WHERE w.competition_id = c.id))
             AND c.notice_date > current_date - 400))
      ORDER BY (c.eais_detail_at IS NULL) DESC, c.notice_date DESC NULLS LAST, c.id DESC LIMIT $1`,
    [limit],
  );
  if (!rows.length) return { checked: 0, queued: 0 };
  const client = new EaisClient();
  await client.open();
  let checked = 0;
  let prizeRows = 0;
  let withPrize = 0;
  let orgs = 0;
  const errors: string[] = [];
  const done: string[] = [];
  // 세움터에 부담을 주지 않게 한 번에 4건씩
  for (let k = 0; k < rows.length && Date.now() < deadline; k += 4) {
    await Promise.all(
      rows.slice(k, k + 4).map(async (r) => {
        try {
          const d = await eaisDetail(client, r.pbp_no);
          const extra = d.prizes.filter((p) => !p.award.startsWith("당선")).length;
          prizeRows += extra;
          if (extra) withPrize++;
          orgs += d.jurors.filter((j) => j.org).length;
          await q(`UPDATE competitions SET eais_detail = $2::jsonb, eais_detail_at = now() WHERE id = $1`, [r.id, JSON.stringify(d)]);
          done.push(r.id);
          checked++;
        } catch (e) {
          errors.push(`${r.id}: ${(e as Error).message}`);
        }
      }),
    );
  }
  await applyEaisDetail(done);
  return { checked, withPrize, prizeRows, orgs, queued: rows.length, calls: client.calls, ...(errors.length ? { errors: errors.slice(0, 5), errorCount: errors.length } : {}) };
}

/** 세움터 명단(이름만)에 첨부 pdf에서 읽어 둔 소속·예비 여부를 입힌다. 세움터 목록을 다시 넣은 뒤와 pdf를 읽은 뒤에 부른다 */
async function applyEaisDocJurors(ids: string[]) {
  if (!ids.length) return;
  await q(
    `UPDATE competition_jurors j SET org = COALESCE(x.org, j.org), reserve = COALESCE(x.reserve, j.reserve)
       FROM competitions c, jsonb_to_recordset(c.doc_jurors) AS x(name text, org text, reserve boolean)
      WHERE c.id = ANY($1::bigint[]) AND c.source = 'eais' AND c.doc_jurors IS NOT NULL
        AND j.competition_id = c.id AND j.name = x.name`,
    [ids],
  );
}

type DocFile = { name: string; url: string };
export const G2B_NO = /R\d{2}[A-Z]{2}\d{8}/;

/** 나라장터 공고번호로 첨부(공고문·지침서·심사지침) 목록. 키가 없거나 못 찾으면 빈 목록 */
export async function g2bFilesByNo(no: string): Promise<DocFile[]> {
  if (!process.env.DATA_GO_KR_KEY?.trim()) return [];
  const r = await callPage("bid", "getBidPblancListInfoServc02", { inqryDiv: "2", bidNtceNo: no, numOfRows: "20", pageNo: "1" });
  const row = [...r.items].sort((x, y) => str(y.bidNtceOrd).localeCompare(str(x.bidNtceOrd)))[0];
  if (!row) return [];
  const files: DocFile[] = [];
  for (let k = 1; k <= 10; k++) {
    const url = str(row[`ntceSpecDocUrl${k}`]);
    if (url) files.push({ name: str(row[`ntceSpecFileNm${k}`]) || `첨부파일 ${k}`, url });
  }
  return files;
}

/** 명단이 있을 만한 나라장터 첨부만, 심사 지침 → 지침서 → 공고문 순 */
export const rosterFiles = (files: DocFile[]) => {
  const rank = (n: string) => (/심사|명단/.test(n) ? 0 : /지침/.test(n) ? 1 : 2);
  return files.filter((f) => /\.(hwpx?|pdf)$/i.test(f.name) && /공고|지침|심사|명단/.test(f.name)).sort((a, b) => rank(a.name) - rank(b.name));
};

/**
 * 세움터 공모의 심사위원 소속: 세움터 목록은 이름만 주므로 문서의 명단 표에서 소속·예비 여부를 읽는다.
 * 스코어러도 "공고문 및 지침서 기재 기준"으로 센다. 읽는 차례:
 *  1) 같은 공모의 나라장터 행(중복으로 숨긴 g2b 행)의 첨부 — 조달청 대행 공모는 명단이 나라장터의 '공모 심사 및 공모안 작성지침'에만 있다
 *  2) 세움터 첨부 공고서·지침서 pdf. 받은 파일 이름에 나라장터 공고번호(R26DC…)가 있으면 그 번호로 나라장터 첨부를 찾아 읽는다(조달청 키 필요)
 * 최근 공고부터, 남은 시간만큼 하고 못 한 것은 다음 실행에서. 명단을 못 찾은 진행중 공모는 3일마다 다시 본다.
 */
export async function collectEaisDocs(deadline: number, limit = 300) {
  const rows = await q<{ id: string; files: DocFile[]; names: string[]; g2b_files: DocFile[] | null }>(
    `SELECT c.id, c.files, array_agg(j.name ORDER BY j.ord) AS names,
            (SELECT g.files FROM competitions g WHERE g.dup_of = c.id AND g.source = 'g2b' AND g.files IS NOT NULL
              ORDER BY g.cycl DESC LIMIT 1) AS g2b_files
       FROM competitions c JOIN competition_jurors j ON j.competition_id = c.id
      WHERE c.source = 'eais' AND c.dup_of IS NULL AND c.files IS NOT NULL
        -- 세움터 상세에서 소속을 이미 받은 공모는 pdf를 읽지 않는다(공사비·대지면적은 아직 공고문에서만)
        AND NOT (EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(c.eais_detail->'jurors', '[]')) e WHERE e->>'org' IS NOT NULL)
                 AND (c.construct_cost IS NOT NULL OR c.docs_at IS NOT NULL))
        AND (c.docs_at IS NULL OR (
             NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(c.doc_jurors, '[]')) e WHERE e->>'org' IS NOT NULL)
             -- 진행중은 3일마다, 소속 읽기 규칙을 넓히기(학교 줄임·LH, 2026-12-11) 전에 읽고 못 찾은 공모는 한 번 더
             AND ((c.status = 'ongoing' AND c.docs_at < now() - interval '3 days') OR c.docs_at < timestamptz '2026-12-11 12:00+09'))
          -- 공사비·대지면적 읽기를 더하기(2026-12-14) 전에 읽은 공모는 한 번 더(공고문에 있는 값만)
          OR (c.docs_at < timestamptz '2026-12-14 12:00+09' AND c.construct_cost IS NULL AND c.extra->'siteArea' IS NULL))
      GROUP BY c.id
      ORDER BY c.notice_date DESC NULLS LAST, c.id DESC LIMIT $1`,
    [limit],
  );
  if (!rows.length) return { checked: 0, queued: 0 };
  const client = new EaisClient();
  await client.open();
  let checked = 0;
  let withOrg = 0;
  let orgs = 0;
  let fromG2b = 0;
  const errors: string[] = [];
  const done: string[] = [];
  for (const r of rows) {
    if (Date.now() > deadline) break;
    let found: DocJuror[] = r.names.map((name) => ({ name, org: null, reserve: false }));
    let act: string | null = null;
    let cost: number | null = null;
    let site: number | null = null;
    const merge = (text: string | null) => {
      if (!text) return 0;
      const info = extractInfo(text);
      act ??= info.archAct ?? null;
      cost ??= info.constructCost ?? null;
      site ??= info.siteArea ?? null;
      const read = orgsForNames(text, r.names);
      found = found.map((j, k) => (j.org ? j : read[k].org ? read[k] : j));
      return read.filter((j) => j.org).length;
    };
    const readG2b = async (files: DocFile[]) => {
      for (const f of rosterFiles(files).slice(0, 3)) {
        if (Date.now() > deadline || found.every((j) => j.org)) return;
        try {
          const buf = await download(f.url);
          if (!buf) continue;
          if (merge(await fileText(f.name, buf))) fromG2b++;
        } catch (e) {
          errors.push(`${r.id} 나라장터 ${f.name}: ${(e as Error).message}`);
        }
      }
    };
    let triedG2b = false;
    if (r.g2b_files?.length) {
      triedG2b = true;
      await readG2b(r.g2b_files);
    }
    for (const f of r.files.slice(0, 2)) {
      if (Date.now() > deadline || found.every((j) => j.org)) break;
      try {
        const got = await client.file(f.url);
        if (!got) continue;
        merge(await fileText(got.name, got.buf));
        const no = got.name.match(G2B_NO)?.[0];
        if (no && !triedG2b && !found.every((j) => j.org)) {
          triedG2b = true;
          await readG2b(await g2bFilesByNo(no));
        }
      } catch (e) {
        errors.push(`${r.id} ${f.name}: ${(e as Error).message}`);
      }
    }
    const n = found.filter((j) => j.org).length;
    if (n) withOrg++;
    orgs += n;
    await q(
      `UPDATE competitions SET doc_jurors = $2::jsonb, docs_at = now(), arch_act = COALESCE(arch_act, $3), construct_cost = COALESCE(construct_cost, $4),
         extra = CASE WHEN $5::numeric IS NULL THEN extra ELSE coalesce(extra, '{}'::jsonb) || jsonb_build_object('siteArea', $5::numeric) END
       WHERE id = $1`,
      [r.id, JSON.stringify(found.map((j) => ({ name: j.name, org: j.org, reserve: j.org ? j.reserve : null }))), act, cost, site],
    );
    done.push(r.id);
    checked++;
  }
  await applyEaisDocJurors(done);
  return { checked, withOrg, orgs, fromG2b, queued: rows.length, calls: client.calls, ...(errors.length ? { errors: errors.slice(0, 5) } : {}) };
}

/** 끝난 시각("YYYY-MM-DD HH:MI", KST)이 지났는지 */
const passedKst = (v: string | null) => {
  if (!v) return false;
  const t = new Date(`${v.length > 10 ? v.replace(" ", "T") : `${v}T23:59`}:00+09:00`).getTime();
  return Number.isFinite(t) && t < Date.now();
};

/**
 * 서울시 '프로젝트 서울' 공모. 목록(2회 호출)은 매번, 상세(공모당 3회)는 처음 보는 것·진행 중인데 3일 지난 것만.
 * 세움터·건축HUB와 겹치는 것은 중복 정리에서 숨긴다(서울에만 있는 공모만 보임).
 */
async function collectSeoul(deadline: number, rereadAll = false) {
  const client = new SeoulClient();
  const list = await client.list(100);
  if (!list.length) throw new Error("프로젝트 서울 목록이 비어 있습니다(화면 구조가 바뀌었을 수 있음).");
  const stored = new Map(
    (
      await q<{ id: string; pbp_no: string; step: string | null; detail_at: string | null; usage: string | null }>(
        `SELECT id, pbp_no, step, detail_at::text, usage FROM competitions WHERE source='seoul'`,
      )
    ).map((r) => [r.pbp_no, r]),
  );
  // 목록 값부터 넣는다(제목·기관·위치·단계·당선 업체)
  const ids = await q<{ id: string; pbp_no: string }>(
    `INSERT INTO competitions (source, pbp_no, cycl, title, org_name, org_type, location, sido, status, step, has_result, link_url)
     SELECT 'seoul', t.seq, '1', t.title, t.org, '서울시·자치구', t.loc, '서울', t.status, t.step, t.res, t.link
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[], $8::text[])
            AS t(seq, title, org, loc, status, step, res, link)
     ON CONFLICT (source, pbp_no, cycl) DO UPDATE SET title=EXCLUDED.title, org_name=EXCLUDED.org_name, location=EXCLUDED.location,
       step=EXCLUDED.step, has_result=EXCLUDED.has_result, link_url=EXCLUDED.link_url, fetched_at=now(),
       status=CASE WHEN EXCLUDED.step = 'CPS4000' THEN 'done' ELSE competitions.status END
     RETURNING id, pbp_no`,
    [
      list.map((i) => i.seq),
      list.map((i) => i.title),
      list.map((i) => i.org),
      list.map((i) => i.location),
      list.map((i) => (i.step === "CPS4000" ? "done" : "ongoing")),
      list.map((i) => i.step),
      list.map((i) => Boolean(i.winner)),
      list.map((i) => seoulDetailUrl(i.seq)),
    ],
  );
  const idOf = new Map(ids.map((r) => [r.pbp_no, r.id]));
  const won = list.filter((i) => i.winner && idOf.get(i.seq));
  if (won.length) {
    await q(
      `INSERT INTO competition_winners (competition_id, rank_sn, award, company, is_winner)
       SELECT t.c, 1, '당선작', t.company, true FROM unnest($1::bigint[], $2::text[]) AS t(c, company)
       ON CONFLICT (competition_id, rank_sn) DO UPDATE SET company = EXCLUDED.company`,
      [won.map((i) => idOf.get(i.seq)), won.map((i) => i.winner)],
    );
  }
  const stale = (at: string | null) => !at || Date.now() - new Date(at).getTime() > 72 * 3600_000;
  const queue = list.filter((i) => {
    const st = stored.get(i.seq);
    // 주용도가 빈 공모는 끝났어도 3일마다 다시(2026-12-15 개요의 '공모 범위' 안 목록에서 주용도·규모를 못 읽던 것 고침)
    return rereadAll || !st?.detail_at || st.step !== i.step || ((i.step !== "CPS4000" || !st.usage) && stale(st.detail_at));
  });
  let details = 0;
  let jurorRows = 0;
  const errors: string[] = [];
  for (const it of queue) {
    if (Date.now() > deadline) break;
    const cid = idOf.get(it.seq);
    if (!cid) continue;
    try {
      const d = await client.detail(it.seq);
      const status = it.step === "CPS4000" || passedKst(d.submitEnd) ? "done" : "ongoing";
      await q(
        `UPDATE competitions SET method=$2, usage=$3, scale_m2=$4, construct_cost=$5, design_fee=$6, notice_at=$7,
           notice_date=substr($7, 1, 10)::date, reg_end=$8, submit_end=$9, review_date=$10::date, announce_date=$11, schedule=$12,
           status=$13, detail_at=now() WHERE id=$1`,
        [cid, d.method, d.usage, d.scale, d.constructCost, d.designFee, d.noticeAt, d.regEnd, d.submitEnd, d.reviewDate, d.announceDate,
          JSON.stringify(d.schedule), status],
      );
      if (d.jurors.length) {
        await q(`DELETE FROM competition_jurors WHERE competition_id = $1`, [cid]);
        const idFor = await jurorIds(d.jurors.map((j) => j.name));
        await q(
          `INSERT INTO competition_jurors (competition_id, judge_no, name, org, reserve, ord)
           SELECT $1, t.no, t.nm, t.org, t.rs, t.ord FROM unnest($2::text[], $3::text[], $4::text[], $5::boolean[], $6::int[]) AS t(no, nm, org, rs, ord)
           ON CONFLICT DO NOTHING`,
          [cid, d.jurors.map((j) => idFor(j.name)), d.jurors.map((j) => j.name), d.jurors.map((j) => j.org), d.jurors.map((j) => j.reserve), d.jurors.map((_, k) => k)],
        );
        jurorRows += d.jurors.length;
      }
      details++;
    } catch (e) {
      errors.push(`${it.seq}: ${(e as Error).message}`);
    }
  }
  return { listed: list.length, details, queued: queue.length, jurorRows, calls: client.calls, ...(errors.length ? { errors: errors.slice(0, 5) } : {}) };
}

interface DupRow {
  id: string;
  source: string;
  title: string;
  org_name: string | null;
  notice_date: string | null;
}

/**
 * 같은 공모가 여러 출처에 있으면 하나만 보이게 한다(dup_of). 우선순위: 건축HUB(심사위원·당선작 상세) > 세움터 > 프로젝트 서울 > 나라장터
 * - 나라장터: 같은 기관이 같은 공모를 공고번호를 바꿔 다시 낸 것(재공고)은 가장 최근 것만 남긴다
 * - 이름 비교(titleKey 앞 8글자)와 공고일 60일 안쪽으로 같은 공모를 찾는다
 */
/** "심사위원 변경 공고문(학성새벽시장 … 설계공모 공고)" 같은 딸린 공고: 괄호 안 공모 이름. 아니면 null */
export function rosterNoticeOf(title: string): string | null {
  const m = title.match(/심사\s*위원[^()]{0,20}(?:변경|명단|선정|공개)[^()]{0,10}\((.{6,})\)\s*$/);
  return m ? m[1].replace(/\s*공고\s*$/, "").trim() : null;
}

async function markDuplicates() {
  const rows = (
    await q<DupRow>(
      `SELECT id, source, title, org_name, to_char(notice_date, 'YYYY-MM-DD') AS notice_date FROM competitions
        ORDER BY notice_date DESC NULLS LAST, id DESC`,
    )
  ).map((r) => {
    // 딸린 공고(심사위원 변경 공고)는 괄호 안 원래 공모 이름으로 비교한다
    const base = (r.source === "g2b" && rosterNoticeOf(r.title)) || r.title;
    const key = titleKey(base);
    const lk = looseKey(base);
    return { ...r, key, head: key.slice(0, 8), lk, tg: trigrams(lk), t: r.notice_date ? new Date(r.notice_date).getTime() : null };
  });
  type Row = (typeof rows)[number];
  const hub = rows.filter((r) => r.source === "hub");
  const eais = rows.filter((r) => r.source === "eais");
  const g2b = rows.filter((r) => r.source === "g2b");
  const target = new Map<string, string | null>();
  // sameCompetition 과 같은 규칙(이름 열쇠 앞 8글자)을 미리 계산한 열쇠로 비교한다(세움터 수천 건 × 건축HUB 수천 건)
  const find = (pool: Row[], r: Row, days = 60) =>
    r.key.length < 4
      ? null
      : (pool.find(
          (h) =>
            h.key.length >= 4 &&
            (h.t == null || r.t == null || Math.abs(h.t - r.t) <= days * 86400_000) &&
            (h.key.includes(r.head) || r.key.includes(h.head)),
        )?.id ?? null);
  // 나라장터 공고명은 세움터·건축HUB와 표기가 자주 달라서("화성소방서 마도119…" ↔ "화성 마도119…") 못 찾으면 느슨하게 한 번 더 본다
  const findLoose = (pool: Row[], r: Row) =>
    pool.find((h) => (h.t == null || r.t == null || Math.abs(h.t - r.t) <= 75 * 86400_000) && looseSame(h, r))?.id ?? null;
  let eaisInHub = 0;
  for (const e of eais) {
    const t = find(hub, e);
    if (t) eaisInHub++;
    target.set(e.id, t);
  }
  const eaisShown = eais.filter((e) => !target.get(e.id));
  // 프로젝트 서울: 건축HUB·세움터에 같은 공모가 있으면 숨긴다
  const seoul = rows.filter((r) => r.source === "seoul");
  let seoulLinked = 0;
  for (const r of seoul) {
    const t = find(hub, r) ?? find(eaisShown, r) ?? findLoose(hub, r) ?? findLoose(eaisShown, r);
    if (t) seoulLinked++;
    target.set(r.id, t);
  }
  const seoulShown = seoul.filter((r) => !target.get(r.id));
  const keeper = new Map<string, string>();
  let g2bLinked = 0;
  let repeated = 0;
  for (const g of g2b) {
    const notice = rosterNoticeOf(g.title) != null;
    const key = `${g.org_name ?? ""}|${g.key}`;
    let t: string | null = notice ? null : (keeper.get(key) ?? null);
    if (t) repeated++;
    else {
      if (!notice) keeper.set(key, g.id);
      t =
        // 딸린 공고(심사위원 변경 공고)는 원래 공고 몇 달 뒤에 나오기도 한다(학성새벽시장: 89일 뒤)
        (notice ? (find(hub, g, 240) ?? find(eaisShown, g, 240) ?? find(seoulShown, g, 240)) : null) ??
        find(hub, g) ?? find(eaisShown, g) ?? find(seoulShown, g) ??
        findLoose(hub, g) ?? findLoose(eaisShown, g) ?? findLoose(seoulShown, g) ??
        // 딸린 공고는 나라장터의 원래 공모 공고에도 붙인다
        (notice ? (find(g2b.filter((x) => x.id !== g.id && !rosterNoticeOf(x.title)), g, 240) ?? findLoose(g2b.filter((x) => x.id !== g.id && !rosterNoticeOf(x.title)), g)) : null);
      if (t) g2bLinked++;
    }
    target.set(g.id, t);
  }
  const changed = [...target.entries()];
  for (let k = 0; k < changed.length; k += 2000) {
    const part = changed.slice(k, k + 2000);
    await q(
      `UPDATE competitions c SET dup_of = t.dup FROM unnest($1::bigint[], $2::bigint[]) AS t(id, dup)
        WHERE c.id = t.id AND c.dup_of IS DISTINCT FROM t.dup`,
      [part.map(([id]) => id), part.map(([, dup]) => dup)],
    );
  }
  // 딸린 공고에서 읽은 심사위원은 명단이 없는 원래 공모로 옮겨 적는다(변경 공고라 그 명단이 최신)
  const notices = g2b.filter((g) => rosterNoticeOf(g.title) && target.get(g.id)).map((g) => [g.id, target.get(g.id)!] as const);
  for (const [from, to] of notices) {
    await q(
      `INSERT INTO competition_jurors (competition_id, judge_no, name, org, position, reserve, fields, ord)
       SELECT $2, j.judge_no, j.name, j.org, j.position, j.reserve, j.fields, j.ord FROM competition_jurors j
        WHERE j.competition_id = $1 AND NOT EXISTS (SELECT 1 FROM competition_jurors x WHERE x.competition_id = $2)
       ON CONFLICT DO NOTHING`,
      [from, to],
    );
  }
  return {
    rosterNotices: notices.length,
    eaisInHub,
    eaisOnly: eais.length - eaisInHub,
    seoulLinked,
    seoulOnly: seoul.length - seoulLinked,
    g2bLinked,
    g2bRepeated: repeated,
    g2bOnly: g2b.length - g2bLinked - repeated,
  };
}

/** 사업범위(건축행위)가 빈 공모(세움터·나라장터·프로젝트 서울)를 공모명 낱말로 채운다. DB만 쓰며 빠르다 */
export async function fillArchAct() {
  const rows = await q<{ id: string; title: string }>(`SELECT id, title FROM competitions WHERE arch_act IS NULL AND source <> 'hub'`);
  const hit = rows.map((r) => ({ id: r.id, act: archActFromText(r.title) })).filter((r): r is { id: string; act: string } => r.act !== null);
  if (hit.length) {
    await q(`UPDATE competitions c SET arch_act = v.act FROM unnest($1::bigint[], $2::text[]) AS v(id, act) WHERE c.id = v.id`, [
      hit.map((r) => r.id),
      hit.map((r) => r.act),
    ]);
  }
  return { empty: rows.length, filled: hit.length };
}

/**
 * 주용도(심사위원·건축가 목록의 '카테고리') 정리·채우기. DB만 쓰며 빠르다.
 * 1) 건축HUB의 띄어쓰기 없는 이름("문화및집회시설")을 세움터 이름("문화 및 집회시설")으로 맞춘다(같은 용도가 둘로 나뉘어 보이던 것)
 * 2) 공고문·화면에도 없는 공모는 공모명 낱말로 짐작해 채우고 extra.usageGuess = true 로 표시(2026-12-15)
 */
export async function fillUsage() {
  const names = Object.values(USAGE);
  const fixed = await q(
    `UPDATE competitions c SET usage = v.n FROM unnest($1::text[]) AS v(n)
      WHERE c.usage IS NOT NULL AND c.usage <> v.n AND replace(c.usage, ' ', '') = replace(v.n, ' ', '') RETURNING 1`,
    [names],
  );
  const rows = await q<{ id: string; title: string }>(`SELECT id, title FROM competitions WHERE usage IS NULL`);
  const hit = rows.map((r) => ({ id: r.id, u: usageFromTitle(r.title) })).filter((r): r is { id: string; u: string } => r.u !== null);
  if (hit.length) {
    await q(
      `UPDATE competitions c SET usage = v.u, extra = coalesce(c.extra, '{}'::jsonb) || '{"usageGuess": true}'::jsonb
         FROM unnest($1::bigint[], $2::text[]) AS v(id, u) WHERE c.id = v.id`,
      [hit.map((r) => r.id), hit.map((r) => r.u)],
    );
  }
  return { renamed: fixed.length, empty: rows.length, guessed: hit.length };
}

/**
 * 나라장터 설계공모 당선작: 조달청 낙찰정보 API(용역 낙찰 목록, 개찰일 기준 7일 구간)에서 공고번호가 같은 낙찰업체를 찾는다.
 * 설계공모는 당선된 업체가 낙찰자로 올라온다(낙찰금액은 비어 있음). 건축HUB·세움터와 겹친 공모는 그쪽에 당선작이 없을 때만 넣는다.
 * 공고명 키워드("설계"·"공모")로 줄여 받는다(collectG2bApi와 같은 키워드). DATA_GO_KR_KEY 필요.
 */
async function collectG2bWinners(days: number, deadline = Infinity, until?: string) {
  if (!process.env.DATA_GO_KR_KEY?.trim()) return { skipped: "DATA_GO_KR_KEY 없음" };
  await ensureEntrants();
  // 당선작이 없는 공모 + 참가업체수를 아직 못 받은 공모. 참가업체수(prtcptCnum)는 나라장터 행 자체에 적어 둔다(entry_count_via 'g2b')
  const rows = await q<{ id: string; pbp_no: string; target: string; no_winner: boolean; no_count: boolean }>(
    `SELECT c.id::text, c.pbp_no, coalesce(c.dup_of, c.id)::text AS target,
            NOT EXISTS (SELECT 1 FROM competition_winners w WHERE w.competition_id = coalesce(c.dup_of, c.id)) AS no_winner,
            c.entry_count IS NULL AS no_count
       FROM competitions c WHERE c.source = 'g2b'`,
  );
  const todo = rows.filter((r) => r.no_winner || r.no_count);
  if (!todo.length) return { found: 0, calls: 0 };
  const rowOf = new Map(todo.map((r) => [r.pbp_no, r]));
  const won = new Map<string, { company: string; at: string }>();
  const counts = new Map<string, { n: number; at: string }>();
  let calls = 0;
  let stopped = false;
  const today = until && until < todayKst() ? until : todayKst();
  for (const w of splitWindows(addDays(today, -days), today).reverse()) {
    if (Date.now() > deadline) {
      stopped = true;
      break;
    }
    for (const kw of ["설계", "공모"]) {
      calls++;
      const raw = await callAll("award", "getScsbidListSttusServcPPSSrch", {
        inqryDiv: "2",
        inqryBgnDt: `${w.from}0000`,
        inqryEndDt: `${w.to}2359`,
        bidNtceNm: kw,
      });
      for (const r of raw) {
        const row = rowOf.get(str(r.bidNtceNo));
        if (!row) continue;
        const at = normDateTime(r.fnlSucsfDate) || normDateTime(r.rlOpengDt);
        const n = Number(str(r.prtcptCnum));
        if (row.no_count && Number.isInteger(n) && n > 0) {
          const cur = counts.get(row.id);
          if (!cur || at > cur.at) counts.set(row.id, { n, at });
        }
        const company = str(r.bidwinnrNm);
        if (!row.no_winner || !company) continue;
        const cur = won.get(row.target);
        if (!cur || at > cur.at) won.set(row.target, { company, at }); // 재공고·재입찰이면 나중 결과
      }
    }
  }
  if (won.size) {
    const ids = [...won.keys()];
    await q(
      `INSERT INTO competition_winners (competition_id, rank_sn, award, company, is_winner)
       SELECT t.c, 1, '당선작', t.company, true FROM unnest($1::bigint[], $2::text[]) AS t(c, company)
       WHERE NOT EXISTS (SELECT 1 FROM competition_winners w WHERE w.competition_id = t.c)`,
      [ids, ids.map((id) => won.get(id)!.company)],
    );
  }
  if (counts.size) {
    const ids = [...counts.keys()];
    await q(
      `UPDATE competitions c SET entry_count = t.n, entry_count_via = 'g2b'
         FROM unnest($1::bigint[], $2::int[]) AS t(id, n) WHERE c.id = t.id`,
      [ids, ids.map((id) => counts.get(id)!.n)],
    );
  }
  return {
    waiting: rows.filter((r) => r.no_winner).length,
    found: won.size,
    countWaiting: rows.filter((r) => r.no_count).length,
    counts: counts.size,
    calls,
    ...(stopped ? { stopped: "시간 부족, 오래된 구간은 다음에" } : {}),
  };
}

/**
 * 세움터·나라장터 심사위원(이름으로 만든 번호 e…) 중 소속을 아는 사람을 건축HUB 심사위원과 소속으로 맞춘다.
 * 건축HUB에 같은 이름이 여럿이라 이름만으로는 못 고르던 사람도, 소속이 같은 사람이 딱 한 명이면 그 번호로 합친다(동명이인 구분).
 * 소속 비교: 띄어쓰기·(주)·㈜·주식회사·(유)·유한회사를 뺀 글자가 같거나 한쪽이 다른 쪽을 포함(4글자 이상). '건축사'처럼 흔한 말은 비교하지 않는다.
 */
export async function resolveJurorsByOrg() {
  const norm = (col: string) =>
    `regexp_replace(lower(${col}), '\\s|\\(주\\)|㈜|주식회사|\\(유\\)|유한회사|\\(사\\)|사단법인', '', 'g')`;
  const rows = await q(
    `WITH hub AS (
       SELECT DISTINCT name, judge_no, ${norm("org")} AS o FROM competition_jurors
        WHERE judge_no !~ '^e[0-9a-f]{31}$' AND org IS NOT NULL AND length(${norm("org")}) >= 4),
     cand AS (
       SELECT j.competition_id, j.judge_no AS old_no, min(h.judge_no) AS new_no, count(DISTINCT h.judge_no) AS n
         FROM competition_jurors j JOIN hub h ON h.name = j.name
        WHERE j.judge_no ~ '^e[0-9a-f]{31}$' AND j.org IS NOT NULL AND length(${norm("j.org")}) >= 4
          AND ${norm("j.org")} NOT IN ('건축사', '건축사사무소', '교수', '공무원')
          AND (h.o = ${norm("j.org")} OR strpos(h.o, ${norm("j.org")}) > 0 OR strpos(${norm("j.org")}, h.o) > 0)
        GROUP BY j.competition_id, j.judge_no)
     UPDATE competition_jurors j SET judge_no = c.new_no
       FROM cand c
      WHERE c.n = 1 AND j.competition_id = c.competition_id AND j.judge_no = c.old_no
        AND NOT EXISTS (SELECT 1 FROM competition_jurors x WHERE x.competition_id = c.competition_id AND x.judge_no = c.new_no)
      RETURNING 1`,
  );
  return { matched: rows.length };
}

/**
 * 수집 한 번.
 * - budgetMs: 이 시간이 지나면 남은 상세 수집은 다음 실행으로 넘긴다(Vercel 함수 제한 300초)
 * - refreshHours: 진행중 공모의 상세를 다시 받는 간격(일정·심사위원이 바뀔 수 있음)
 */
export async function runCollect({
  budgetMs = 230_000,
  kind = "daily",
  refreshHours = 72,
  g2bDays = 90,
  g2bApiDays = 14,
  fullList = false,
  skipHub = false,
  skipEais = false,
  rereadG2bJurors = false,
  retryG2bNoJurors = false, // 명단 못 찾은 나라장터 공모만 첨부를 다시 읽기(pdf 읽기 추가 뒤 2026-12-10)
  g2bUntil = "", // 나라장터 공고·당선작을 이 날(YYYYMMDD)부터 거꾸로 받기(지난 해 채우기용). 비우면 오늘부터
  g2bWinnerDays = 21, // 나라장터 당선작(낙찰정보 API)을 찾을 기간(개찰일 기준, 일). 0이면 건너뜀
  rereadG2bIds = [] as number[], // 이 나라장터 공모들만 명단을 지우고 첨부를 다시 읽기(읽기 규칙을 고친 뒤 잘못 읽힌 공모)
  skipSeoul = false,
  rereadSeoul = false, // 프로젝트 서울 상세를 모두 다시 읽기(읽기 규칙을 고친 뒤)
  purgePlus = false, // 스코어러 플러스에서 모았던 공모를 지운다(대표 지시 2026-12-10: 약관 위험으로 수집 중단·삭제)
  eaisDocsMs = 50_000, // 세움터 첨부 pdf(심사위원 소속) 읽기에 쓸 시간. 0이면 건너뜀
  eaisDetailMs = 60_000, // 세움터 공고 상세(심사위원 소속·2등 이하 입상작)에 쓸 시간. 0이면 건너뜀
  architectsMs = 30_000, // 대한건축사협회에서 사무소 주소 찾기에 쓸 시간. 0이면 건너뜀
  hubResultsMs = 25_000, // 건축HUB 심사결과서류(참가 사무소)에 쓸 시간. 0이면 건너뜀(직원이 읽은 파일 입히기도 건너뜀)
  hubOpinionsMs = 0, // 건축HUB 심사평(심사의견 PDF 글자·OCR)에 쓸 시간. 매일 실행은 따로(cron/hub-opinions-daily)라 기본 0
} = {}) {
  const started = Date.now();
  await ensureSchema();
  const [run] = await q<{ id: string }>(`INSERT INTO competition_collect_runs (kind) VALUES ($1) RETURNING id`, [kind]);
  const hub = new HubClient();
  const summary: Record<string, unknown> = {};
  let ok = true;
  // 세움터(가장 많은 출처)는 빠르니(요청 5번) 먼저 받는다. 건축HUB가 막혀도 세움터·나라장터는 계속 받는다
  try {
    summary.eais = skipEais ? { skipped: "세움터 건너뜀" } : await collectEais();
  } catch (e) {
    ok = false;
    summary.eais = { error: (e as Error).message };
  }
  try {
    summary.seoul = skipSeoul ? { skipped: "프로젝트 서울 건너뜀" } : await collectSeoul(started + (rereadSeoul ? 150_000 : 40_000), rereadSeoul);
  } catch (e) {
    ok = false;
    summary.seoul = { error: (e as Error).message };
  }
  if (purgePlus) {
    try {
      // 심사위원·당선작은 공모를 지우기 전에, 그 공모를 dup_of 로 가리키던 행은 풀어 둔다(아래 중복 정리에서 다시 계산)
      const plusIds = `SELECT id FROM competitions WHERE source = 'plus'`;
      const jurors = await q(`DELETE FROM competition_jurors WHERE competition_id IN (${plusIds}) RETURNING 1`);
      await q(`DELETE FROM competition_winners WHERE competition_id IN (${plusIds})`);
      await q(`UPDATE competitions SET dup_of = NULL WHERE dup_of IN (${plusIds})`);
      const rows = await q(`DELETE FROM competitions WHERE source = 'plus' RETURNING 1`);
      summary.purgePlus = { competitions: rows.length, jurorRows: jurors.length };
    } catch (e) {
      ok = false;
      summary.purgePlus = { error: (e as Error).message };
    }
  }
  // 뒤의 나라장터·중복 정리에 쓸 시간을 남긴다
  const hubBudget = budgetMs - 45_000;
  try {
    if (skipHub) throw new Error("건축HUB 건너뜀(요청)");
    await hub.open();
    const stored = new Map(
      (
        await q<Stored & { pbp_no: string; cycl: string; winners_old: boolean | null }>(
          // winners_old: 공동응모 사무소를 받기 전(2026-12-16 14:00 KST 이전)에 받은 당선작 → 한 번 다시 받는다
          `SELECT id, pbp_no, cycl, step, status, detail_at::text, winners_at::text, has_result,
                  (winners_at < '2026-12-16 14:00+09') AS winners_old FROM competitions WHERE source='hub'`,
        )
      ).map((r) => [`${r.pbp_no}|${r.cycl}`, r]),
    );
    // 이미 다 받은 공모(진행단계 그대로, 상세·당선작 있음)만 나오는 쪽이면 완료 목록은 더 넘기지 않는다(최신순 목록)
    const known = (it: HubListItem) => {
      const s = stored.get(`${it.pbpNo}|${it.cycl}`);
      return Boolean(s?.detail_at && s.step === it.step && (it.mode !== "I" || (s.winners_at && !s.winners_old)));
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
    // 공동응모 사무소를 받기 전에 받은 당선작(winners_old)도 한 번 다시 받는다. 처음 보는 것부터
    const winnerQueue = items
      .filter((it) => {
        const s = stored.get(`${it.pbpNo}|${it.cycl}`);
        return it.mode === "I" && (!s?.winners_at || s.step !== it.step || Boolean(s.winners_old));
      })
      .sort((a, b) => Number(Boolean(stored.get(`${a.pbpNo}|${a.cycl}`)?.winners_at)) - Number(Boolean(stored.get(`${b.pbpNo}|${b.cycl}`)?.winners_at)));
    let details = 0;
    let jurorRows = 0;
    let winnerSets = 0;
    const errors: string[] = [];
    const timeLeft = () => hubBudget - (Date.now() - started);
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
    // 심사결과서류(의결서의 참가 사무소, 심사의견 PDF). 정해진 시간만큼, 못 한 것은 다음 실행에서
    if (hubResultsMs > 0) {
      try {
        summary.hubResults = await collectHubResults(hub, Math.min(Date.now() + hubResultsMs, started + hubBudget));
      } catch (e) {
        errors.push(`심사결과서류: ${(e as Error).message}`);
      }
    }
    if (hubOpinionsMs > 0) {
      try {
        summary.hubOpinions = await collectHubOpinions(hub, Math.min(Date.now() + hubOpinionsMs, started + hubBudget));
      } catch (e) {
        errors.push(`심사평: ${(e as Error).message}`);
      }
    }
    summary.details = { done: details, queued: detailQueue.length, jurorRows };
    summary.winners = { done: winnerSets, queued: winnerQueue.length };
    if (errors.length) {
      ok = false;
      summary.errors = errors.slice(0, 20);
    }

    const remaining = detailQueue.length - details + Math.max(0, winnerQueue.length - winnerSets);
    summary.remaining = remaining;
  } catch (e) {
    if (!skipHub) ok = false;
    summary.hubError = (e as Error).message;
  }
  const left = () => budgetMs - (Date.now() - started);
  // 나라장터 공고: 건축HUB 입찰정보(건축 업종) + 조달청 API(모든 용역)
  const g2b: Record<string, unknown> = {};
  if (skipHub) g2b.hub = { skipped: "건축HUB 건너뜀" };
  else if (left() > 25_000) {
    try {
      g2b.hub = await collectG2bHub(hub, g2bDays);
    } catch (e) {
      ok = false;
      g2b.hub = { error: (e as Error).message };
    }
  } else g2b.hub = { skipped: "시간 부족" };
  try {
    g2b.api = g2bApiDays > 0 ? await collectG2bApi(g2bApiDays, started + budgetMs - 15_000, g2bUntil || undefined) : { skipped: "요청" };
  } catch (e) {
    ok = false;
    g2b.api = { error: (e as Error).message };
  }
  try {
    g2b.winners = g2bWinnerDays > 0 ? await collectG2bWinners(g2bWinnerDays, started + budgetMs - 15_000, g2bUntil || undefined) : { skipped: "요청" };
  } catch (e) {
    ok = false;
    g2b.winners = { error: (e as Error).message };
  }
  try {
    summary.archAct = await fillArchAct();
  } catch (e) {
    ok = false;
    summary.archAct = { error: (e as Error).message };
  }
  try {
    summary.usage = await fillUsage();
  } catch (e) {
    ok = false;
    summary.usage = { error: (e as Error).message };
  }
  try {
    await q(`DELETE FROM competitions WHERE source='g2b' AND title ~ $1`, [NOT_COMPETITION.source]);
    summary.dedup = await markDuplicates();
  } catch (e) {
    ok = false;
    summary.dedup = { error: (e as Error).message };
  }
  // 세움터 공고 상세(심사위원 소속·2등 이하 입상작). 정해진 시간만큼, 못 한 것은 다음 실행에서
  try {
    summary.eaisDetail = eaisDetailMs > 0 ? await collectEaisDetail(Math.min(Date.now() + eaisDetailMs, started + budgetMs - 10_000)) : { skipped: "요청" };
  } catch (e) {
    ok = false;
    summary.eaisDetail = { error: (e as Error).message };
  }
  // 세움터 심사위원 소속(첨부 pdf). 정해진 시간만큼, 못 한 것은 다음 실행에서
  try {
    summary.eaisDocs = eaisDocsMs > 0 ? await collectEaisDocs(Math.min(Date.now() + eaisDocsMs, started + budgetMs - 10_000)) : { skipped: "요청" };
  } catch (e) {
    ok = false;
    summary.eaisDocs = { error: (e as Error).message };
  }
  // 나라장터에서만 나온 공모의 심사위원(첨부 공고문). 남은 시간만큼, 못 한 것은 다음 실행에서
  try {
    if (rereadG2bIds.length && !rereadG2bJurors) {
      await q(`DELETE FROM competition_jurors WHERE competition_id = ANY($1::bigint[]) AND competition_id IN (SELECT id FROM competitions WHERE source = 'g2b')`, [rereadG2bIds]);
      await q(`UPDATE competitions SET detail_at = NULL WHERE source = 'g2b' AND id = ANY($1::bigint[])`, [rereadG2bIds]);
    }
    if (retryG2bNoJurors && !rereadG2bJurors) {
      await q(
        `UPDATE competitions c SET detail_at = NULL WHERE c.source = 'g2b' AND c.dup_of IS NULL AND c.files IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM competition_jurors j WHERE j.competition_id = c.id)`,
      );
    }
    if (rereadG2bJurors) {
      // 명단 읽는 규칙을 고친 뒤 다시 읽을 때: 첨부에서 읽은 명단(나라장터 행)만 지우고 처음부터
      await q(`DELETE FROM competition_jurors j USING competitions c WHERE c.id = j.competition_id AND c.source = 'g2b'`);
      // 예전에 추정가격을 예정공사비 칸에 넣었던 것도 지우고 다시(설계비는 목록 값이 다음 수집에 다시 들어감)
      await q(`UPDATE competitions SET detail_at = NULL, construct_cost = NULL, usage = NULL, scale_m2 = NULL WHERE source = 'g2b'`);
    }
    g2b.docs = await collectG2bDocs(started + budgetMs - 5_000);
  } catch (e) {
    ok = false;
    g2b.docs = { error: (e as Error).message };
  }
  summary.g2b = g2b;
  try {
    summary.jurorsByOrg = await resolveJurorsByOrg();
  } catch (e) {
    summary.jurorsByOrg = { error: (e as Error).message };
  }
  // 동명이인 나누기(소속 기준). 새로 들어온 줄도 이름 번호로 붙으니 수집 때마다 다시 맞춘다(2026-12-15)
  try {
    const r = await splitJurors(true);
    summary.jurorSplit = { jurors: r.jurorsAfter, namesSplit: r.namesSplit, applied: r.applied };
  } catch (e) {
    summary.jurorSplit = { error: (e as Error).message };
  }
  // 건축가 상세의 대표 건축사·주소(대한건축사협회). 수집 뒤 남는 시간(최대 30초)에 입상 많은 사무소부터
  try {
    summary.architects = architectsMs > 0 ? await fillArchitectOffices(Math.max(0, Math.min(architectsMs, started + budgetMs + 30_000 - Date.now()))) : { skipped: "요청" };
  } catch (e) {
    summary.architects = { error: (e as Error).message };
  }
  summary.calls = hub.calls;
  summary.seconds = Math.round((Date.now() - started) / 1000);
  await q(`UPDATE competition_collect_runs SET finished_at = now(), ok = $2, summary = $3 WHERE id = $1`, [run.id, ok, JSON.stringify(summary)]);
  return { ok, ...summary };
}
