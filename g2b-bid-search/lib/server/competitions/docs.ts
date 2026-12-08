// 나라장터 공고 첨부파일(공고문·지침서)에서 글자를 뽑는다. 외부 라이브러리 없이 hwpx(zip+XML)와 hwp(복합문서+zlib)를 읽는다.
// 심사위원 명단이 공고문에 실린 설계공모가 많아서(스코어러도 이 방식), 나라장터에서만 나온 공모의 심사위원을 채우는 데 쓴다.
import { inflateRawSync, inflateSync } from "node:zlib";

/* ---------------- zip (hwpx) ---------------- */

export function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip 끝 표시가 없습니다");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + csize);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) out.set(name, inflateRawSync(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function decodeXml(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

/** hwpx 본문 글자. 표의 칸은 " | ", 줄(행·문단)은 줄바꿈으로 */
export function hwpxText(buf: Buffer) {
  const files = unzip(buf);
  const sections = [...files.keys()].filter((k) => /^Contents\/section\d+\.xml$/i.test(k)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  return sections
    .map((k) =>
      decodeXml(
        files
          .get(k)!
          .toString("utf8")
          .replace(/<hp:tab\b[^>]*\/>/g, " ")
          // 칸 안의 여러 문단은 한 칸으로 붙인다(표 안의 표는 드물어 단순 처리)
          .replace(/<hp:tc\b[\s\S]*?<\/hp:tc>/g, (tc) => tc.replace(/<\/hp:p>/g, " "))
          .replace(/<\/hp:tc>/g, " | ")
          .replace(/<\/hp:tr>/g, "\n")
          .replace(/<\/hp:p>/g, "\n")
          .replace(/<[^>]+>/g, ""),
      ),
    )
    .join("\n");
}

/* ---------------- 복합문서(CFB) + hwp 5.0 ---------------- */

const FREE = 0xffffffff;
const END = 0xfffffffe;

function cfbStreams(buf: Buffer): Map<string, Buffer> {
  if (buf.readUInt32LE(0) !== 0xe011cfd0) throw new Error("hwp(복합문서) 형식이 아닙니다");
  const secSize = 1 << buf.readUInt16LE(30);
  const miniSize = 1 << buf.readUInt16LE(32);
  const fatCount = buf.readUInt32LE(44);
  const dirStart = buf.readUInt32LE(48);
  const miniCutoff = buf.readUInt32LE(56);
  const miniFatStart = buf.readUInt32LE(60);
  let difatStart = buf.readUInt32LE(68);
  const sec = (n: number) => buf.subarray(512 + n * secSize, 512 + (n + 1) * secSize);
  const difat: number[] = [];
  for (let i = 0; i < 109; i++) difat.push(buf.readUInt32LE(76 + i * 4));
  while (difatStart !== END && difatStart !== FREE && difat.length < fatCount + 200) {
    const s = sec(difatStart);
    for (let i = 0; i < secSize / 4 - 1; i++) difat.push(s.readUInt32LE(i * 4));
    difatStart = s.readUInt32LE(secSize - 4);
  }
  const fat: number[] = [];
  for (const f of difat.slice(0, fatCount)) {
    if (f === FREE || f === END) continue;
    const s = sec(f);
    for (let i = 0; i < secSize / 4; i++) fat.push(s.readUInt32LE(i * 4));
  }
  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    for (let n = start; n !== END && n !== FREE && n < table.length && out.length < 1_000_000; n = table[n]) out.push(n);
    return out;
  };
  const read = (start: number) => Buffer.concat(chain(start, fat).map(sec));
  const dir = read(dirStart);
  const entries: { name: string; type: number; start: number; size: number; child: number; left: number; right: number }[] = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nameLen = dir.readUInt16LE(o + 64);
    entries.push({
      name: dir.subarray(o, o + Math.max(0, nameLen - 2)).toString("utf16le"),
      type: dir[o + 66],
      left: dir.readUInt32LE(o + 68),
      right: dir.readUInt32LE(o + 72),
      child: dir.readUInt32LE(o + 76),
      start: dir.readUInt32LE(o + 116),
      size: dir.readUInt32LE(o + 120),
    });
  }
  const root = entries[0];
  const miniStream = read(root.start);
  const miniFat: number[] = [];
  if (miniFatStart !== END && miniFatStart !== FREE) {
    const m = read(miniFatStart);
    for (let i = 0; i + 4 <= m.length; i += 4) miniFat.push(m.readUInt32LE(i));
  }
  const readMini = (start: number) => Buffer.concat(chain(start, miniFat).map((n) => miniStream.subarray(n * miniSize, (n + 1) * miniSize)));
  const out = new Map<string, Buffer>();
  // 저장소(폴더) 아래 이름을 "폴더/이름"으로 모은다
  const walk = (idx: number, prefix: string, seen: Set<number>) => {
    if (idx === FREE || idx >= entries.length || seen.has(idx)) return;
    seen.add(idx);
    const e = entries[idx];
    walk(e.left, prefix, seen);
    walk(e.right, prefix, seen);
    const path = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.type === 2) out.set(path, (e.size < miniCutoff ? readMini(e.start) : read(e.start)).subarray(0, e.size));
    else if (e.type === 1) walk(e.child, path, seen);
  };
  walk(root.child, "", new Set());
  return out;
}

/** hwp 5.0 본문 글자(문단마다 줄바꿈). 표의 칸도 문단이라 한 줄씩 나온다 */
export function hwpText(buf: Buffer) {
  const streams = cfbStreams(buf);
  const header = streams.get("FileHeader");
  if (!header) throw new Error("hwp 머리글이 없습니다");
  const flags = header.readUInt32LE(36);
  if (flags & 2) throw new Error("암호가 걸린 hwp입니다");
  const compressed = (flags & 1) === 1;
  const sections = [...streams.keys()].filter((k) => /^BodyText\/Section\d+$/.test(k)).sort((a, b) => Number(a.match(/\d+$/)![0]) - Number(b.match(/\d+$/)![0]));
  const lines: string[] = [];
  for (const k of sections) {
    let data = streams.get(k)!;
    if (compressed) {
      try {
        data = inflateRawSync(data);
      } catch {
        data = inflateSync(data);
      }
    }
    for (let p = 0; p + 4 <= data.length; ) {
      const h = data.readUInt32LE(p);
      const tag = h & 0x3ff;
      let size = h >>> 20;
      p += 4;
      if (size === 0xfff) {
        size = data.readUInt32LE(p);
        p += 4;
      }
      if (tag === 67) lines.push(paraText(data.subarray(p, p + size)));
      p += size;
    }
  }
  return lines.join("\n");
}

/** HWPTAG_PARA_TEXT: UTF-16LE. 0~31 은 제어문자이고 일부는 뒤에 7글자(14바이트)를 더 차지한다 */
function paraText(b: Buffer) {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) {
    const c = b.readUInt16LE(i);
    if (c < 32) {
      if (c === 9) s += " ";
      if ([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].includes(c)) i += 14;
      continue;
    }
    s += String.fromCharCode(c);
  }
  return s;
}

/** 파일 이름으로 형식을 골라 글자를 뽑는다. pdf 등은 null */
export function docText(name: string, buf: Buffer): string | null {
  if (/\.hwpx$/i.test(name) || (buf[0] === 0x50 && buf[1] === 0x4b)) return hwpxText(buf);
  if (/\.hwp$/i.test(name) || buf.readUInt32LE(0) === 0xe011cfd0) return hwpText(buf);
  return null;
}

/* ---------------- 심사위원 명단 읽기 ---------------- */

export interface DocJuror {
  name: string;
  org: string | null;
  reserve: boolean;
}

const SURNAMES = new Set(
  "김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부가복태목형피두감음빈동온호범좌팽승간상갈시".split(""),
);
const NOT_NAME = new Set(
  "구분 성명 소속 비고 분야 연번 순번 예비 위원 위원장 내용 일정 기타 소계 합계 직위 직책 교수 대표 소장 건축사 공무원 성별 구조 조경 계획 도시 설비 전기 토목 소방 기계 실내 전문 전문가 건축계획 건축설계 시공 주소 연락처 이름 성함 공개 명단 심사 심사위원 기술 운영 간사 발주처 발주기관 민간 내부 외부 학계 업계 공공 부교수 정교수 조교수 대학원 이사 원장 회장 실장 부장 과장 팀장 국장 차장 주무관 사무관 서기관 상임 비상임 당연직 위촉직 금지 제출 접수 신청 결과 발표 전원 과반 결원 대체 순서 가나다 위촉 확정 구성 해당 기피 회피 제척 평가 투표 공모 공모안 참가 응모".split(" "),
);
const ORG_RE = /대학|건축|사무소|청$|시$|도$|군$|구청|공사$|공단|연구|ENG|엔지니어링|㈜|\(주\)|\(유\)|\(사\)|학과|학부|센터|협회|재단|디자인|주식회사|청사|위원회|국$|과$|부$|원$|소$|처$|실$/;
const STOP_RE = /기술\s*검토\s*위원|기술\s*위원|운영\s*위원|간사|\[별표|별표\s*\d|평가\s*(?:주안|항목|분야|기준)|심사\s*(?:기준|항목)|붙임\s*\d|배\s*점|감점|공통\s*사항|세부\s*사항/;
const REGION = new Set("서울 부산 대구 인천 광주 대전 울산 세종 경기 강원 충북 충남 전북 전남 경북 경남 제주 경상 전라 충청 전남광주".split(" "));
/** 이름이 아닌 낱말 꼴: 직위, 학교 줄임(○○대), 표 머리·평가 낱말 */
const NOT_NAME_RE = /(?:실장|과장|팀장|국장|부장|원장|처장|교수|사항|기준|항목|분야|위반|심사|검토|상한|비중|배점|감점|대)$|및/;

const FIELD_RE = /^(?:건축|구조|조경|도시|설비|전기|토목|소방|기계|실내|인테리어|환경|교통|건축계획|건축설계|건축구조|건축시공|도시계획|도시설계|조경설계|전문분야|분야)$/;

/** 이름 칸인가. 표 머리에 "성명"이 보였으면 드문 성씨도 받는다(strict=false) */
function nameOf(cell: string, strict = true): string | null {
  const c = cell.trim();
  if (!/^[가-힣](?:\s?[가-힣]){1,3}$/.test(c)) return null;
  const n = c.replace(/\s/g, "");
  if (n.length < 2 || n.length > 4 || NOT_NAME.has(n) || REGION.has(n) || FIELD_RE.test(n) || ORG_RE.test(n) || (n.length >= 3 && NOT_NAME_RE.test(n))) return null;
  if (strict && !SURNAMES.has(n[0])) return null;
  return n;
}
const orgOf = (cell: string | undefined) => {
  const c = (cell ?? "").trim();
  return c && c.length <= 60 && !FIELD_RE.test(c) && !nameOf(c, false) && ORG_RE.test(c) ? c : null;
};

/** 한 구간(심사위원 낱말 뒤 최대 70줄)에서 이름을 모은다 */
function scan(lines: string[], from: number): DocJuror[] {
  const out: DocJuror[] = [];
  let reserveMode = false;
  let header = false; // "성명" 머리를 봤는가
  let orgAfter: boolean | null = null; // 소속 칸이 이름 칸 뒤에 있는가(머리로 판단)
  for (let i = from; i < Math.min(lines.length, from + 70); i++) {
    const line = lines[i].trim();
    if (i > from && out.length && (STOP_RE.test(line) || /^[다라마바사아자차카타파하]\.\s/.test(line) || /^\d+\.\s+\S/.test(line))) break;
    if (!line) continue;
    const cells = line.split("|").map((c) => c.trim()).filter(Boolean);
    if (cells.some((c) => /^성\s*명$|^성\s*함$|^이\s*름$/.test(c))) {
      header = true;
      // 한 행에 머리가 다 있으면(hwpx) 소속이 이름 뒤인지 여기서 안다
      const ni = cells.findIndex((c) => /^성\s*명$|^성\s*함$|^이\s*름$/.test(c));
      const oi = cells.findIndex((c) => /^소\s*속/.test(c));
      if (oi >= 0) orgAfter = oi > ni;
      continue;
    }
    if (cells.length === 1 && /^소\s*속/.test(cells[0])) {
      // hwp: 머리 칸이 한 줄씩. "성명" 다음에 "소속"이 오면 각 행도 이름 다음 줄이 소속
      orgAfter = header;
      continue;
    }
    const strict = !header;
    const hasName = cells.some((c) => nameOf(c, strict));
    // 예비 명단 머리("【예비위원 명단】", "□ 예비심사위원"). "(위원 5인, 예비 2인)" 같은 앞머리 줄은 아님
    if (!hasName && line.length < 40 && (/^[\s【\[□■○◦●▣(<]*예비/.test(line) || (out.length > 0 && /예비/.test(line) && /명단|위원/.test(line)))) reserveMode = true;
    if (cells.length >= 2) {
      const k = cells.findIndex((c) => nameOf(c, strict));
      if (k < 0) continue;
      const org = cells.map((c, j) => (j === k ? null : orgOf(c))).find(Boolean) ?? null;
      out.push({ name: nameOf(cells[k], strict)!, org, reserve: reserveMode || cells.some((c) => /예비/.test(c)) });
    } else {
      const n = nameOf(line, strict);
      if (!n) continue;
      // hwp는 칸이 한 줄씩: 이름 다음 한두 줄(소속·비고)에 "예비"가 있으면 예비 위원
      let rowReserve = false;
      for (let k = 1; k <= 2 && i + k < lines.length; k++) {
        if (nameOf(lines[i + k], strict)) break;
        if (/예비/.test(lines[i + k])) rowReserve = true;
      }
      if (orgAfter === true && i + 1 < lines.length) {
        // 머리가 "성명 → 소속" 순서면 다음 줄은 (짧은 회사 이름이라도) 소속 칸이다. 이름으로 다시 읽지 않게 건너뛴다
        const next = lines[i + 1].trim();
        const isOrg = next && !/^\d+$|^예비/.test(next) && next.length <= 60;
        out.push({ name: n, org: isOrg ? next : null, reserve: reserveMode || rowReserve });
        if (isOrg) i++;
        continue;
      }
      out.push({ name: n, org: orgOf(lines[i + 1]) ?? orgOf(lines[i - 1]), reserve: reserveMode || rowReserve });
    }
  }
  return out;
}

/**
 * 공고문·지침서 글자에서 심사위원 명단을 찾는다.
 * "심사위원 … 명단", "□ 심사위원" 같은 줄 뒤 70줄 안을 보고, 소속이 붙은 이름이 3명 이상(절반 이상) 나온 구간 중 가장 많은 것을 쓴다.
 * 이름은 흔한 성씨로 시작하는 2~4글자 한글 칸, 소속은 같은 행(또는 hwp는 앞뒤 줄)의 기관 같은 칸.
 */
export function extractJurors(text: string): DocJuror[] {
  const lines = text.split(/\r?\n/);
  let best: DocJuror[] = [];
  let bestScore = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!/심사\s*위원/.test(lines[i]) || !/명단|□|■|◦|○/.test(lines[i])) continue;
    const got = scan(lines, i);
    const uniq = [...new Map(got.map((j) => [j.name, j])).values()];
    // 진짜 명단은 거의 모두 소속이 있다. 신청서 서식(전화번호·소재지 …)을 명단으로 잘못 읽지 않도록 소속 있는 사람 수로 고른다
    const score = uniq.filter((j) => j.org).length;
    if (score >= 3 && score >= uniq.length / 2 && score > bestScore) {
      best = uniq;
      bestScore = score;
    }
  }
  return best;
}
