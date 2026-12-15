// 나라장터 공고 첨부파일(공고문·지침서)에서 글자를 뽑는다. 외부 라이브러리 없이 hwpx(zip+XML)와 hwp(복합문서+zlib)를 읽는다.
// 심사위원 명단이 공고문에 실린 설계공모가 많아서(스코어러도 이 방식), 나라장터에서만 나온 공모의 심사위원을 채우는 데 쓴다.
import { inflateRawSync, inflateSync } from "node:zlib";
import { USAGE } from "./eais";
import { archActFromText } from "./archAct";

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
    // 이름: utf8 표시(bit 11)가 없으면 윈도우 압축(CP949)일 수 있다
    const rawName = buf.subarray(p + 46, p + 46 + nameLen);
    const utf8 = (buf.readUInt16LE(p + 8) & 0x800) !== 0 || !/[\x80-\xff]/.test(rawName.toString("latin1"));
    let name = rawName.toString("utf8");
    if (!utf8 && name.includes("\uFFFD")) name = new TextDecoder("euc-kr").decode(rawName);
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

/**
 * pdf 본문 글자(세움터 공고서·지침서). 글자 조각을 같은 높이(y)끼리 한 줄로 모으고 왼쪽부터 늘어놓는다.
 * 조각 사이가 글자 크기의 1.5배보다 넓으면 표의 다른 칸으로 보고 " | "로 잇는다(hwpx 글자와 같은 꼴이 되게).
 */
export async function pdfText(buf: Buffer, maxPages = 60): Promise<string> {
  const { extractTextItems, getDocumentProxy } = await import("unpdf");
  // 한글 글꼴을 싣지 않은 pdf는 CMap 파일이 있어야 글자가 나온다. unpdf가 경로를 못 찾는 환경(묶음 실행)에서도 되게 직접 넘긴다
  const { existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = join(process.cwd(), "node_modules", "pdfjs-dist");
  const opts = existsSync(join(dir, "cmaps"))
    ? { cMapUrl: `${join(dir, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(dir, "standard_fonts")}/`, useSystemFonts: false }
    : {};
  const pdf = await getDocumentProxy(new Uint8Array(buf), opts);
  try {
    const pages = Math.min(pdf.numPages, maxPages);
    const { items } = await extractTextItems(pdf, { pages: Array.from({ length: pages }, (_, i) => i + 1) });
    const out: string[] = [];
    for (const page of items) {
      const rows: { y: number; size: number; parts: { x: number; end: number; str: string }[] }[] = [];
      for (const it of page) {
        const str = it.str;
        if (!str || !str.trim()) continue;
        const size = it.fontSize || it.height || 10;
        // 같은 줄: y 차이가 글자 크기의 절반 이하
        let row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, Math.min(r.size, size) * 0.5));
        if (!row) {
          row = { y: it.y, size, parts: [] };
          rows.push(row);
        }
        row.parts.push({ x: it.x, end: it.x + it.width, str });
      }
      rows.sort((a, b) => b.y - a.y); // pdf 좌표는 아래가 0
      for (const r of rows) {
        r.parts.sort((a, b) => a.x - b.x);
        let line = "";
        let prevEnd: number | null = null;
        for (const p of r.parts) {
          const gap = prevEnd == null ? 0 : p.x - prevEnd;
          line += prevEnd == null ? p.str : gap > r.size * 1.5 ? ` | ${p.str}` : gap > r.size * 0.2 ? ` ${p.str}` : p.str;
          prevEnd = p.end;
        }
        out.push(line.replace(/\s+/g, " ").trim());
      }
    }
    return out.join("\n");
  } finally {
    await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.();
  }
}

/** 파일 이름으로 형식을 골라 글자를 뽑는다. pdf 등은 null. zip 묶음(hwpx가 아닌 zip)은 fileText로 */
export function docText(name: string, buf: Buffer): string | null {
  if (/\.hwpx$/i.test(name) || (buf[0] === 0x50 && buf[1] === 0x4b)) return hwpxText(buf);
  if (/\.hwp$/i.test(name) || buf.readUInt32LE(0) === 0xe011cfd0) return hwpText(buf);
  return null;
}

const isZip = (buf: Buffer) => buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;
const isPdf = (buf: Buffer) => buf.subarray(0, 4).toString() === "%PDF";

/** xlsx 글자(공유 문자열 + 시트 칸). 행은 줄바꿈, 칸은 " | " */
export function xlsxText(files: Map<string, Buffer>): string {
  const shared = [...(files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    decodeXml([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join("")),
  );
  const sheets = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort();
  const out: string[] = [];
  for (const k of sheets) {
    for (const row of files.get(k)!.toString("utf8").matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const c of row[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const v = c[2]?.match(/<v>([^<]*)<\/v>/)?.[1];
        const inline = c[2]?.match(/<t[^>]*>([^<]*)<\/t>/)?.[1];
        const text = /t="s"/.test(c[1]) && v != null ? shared[Number(v)] : inline != null ? decodeXml(inline) : v != null ? decodeXml(v) : "";
        if (text?.trim()) cells.push(text.trim());
      }
      if (cells.length) out.push(cells.join(" | "));
    }
  }
  return out.join("\n");
}

/**
 * 첨부 하나의 글자: pdf·hwp·hwpx·xlsx, 그리고 그것들을 묶은 zip(한 단계, 명단이 zip 속 지침서에만 있는 공모가 있음, 2026-12-14).
 * 읽을 수 없는 형식은 null
 */
/** 첨부 글자. Postgres TEXT에 못 넣는 빈 글자(NUL) 등 제어 문자는 뺀다(2026-12-15 'invalid byte sequence 0x00'으로 백필이 멈춤) */
export async function fileText(name: string, buf: Buffer, depth = 0): Promise<string | null> {
  const t = await fileTextRaw(name, buf, depth);
  return t == null ? null : t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
}

async function fileTextRaw(name: string, buf: Buffer, depth = 0): Promise<string | null> {
  if (/\.pdf$/i.test(name) || isPdf(buf)) return pdfText(buf);
  if (!isZip(buf)) return docText(name, buf);
  const files = unzip(buf);
  if ([...files.keys()].some((k) => /^Contents\/section\d+\.xml$/i.test(k))) return hwpxText(buf);
  if (files.has("xl/sharedStrings.xml") || [...files.keys()].some((k) => /^xl\/worksheets\//.test(k))) return xlsxText(files);
  if (depth > 0) return null;
  // 묶음: 공고문·지침서·명단 순으로 앞에 두고, 읽히는 것만 이어 붙인다
  const rank = (n: string) => (/명단|심사/.test(n) ? 0 : /공고/.test(n) ? 1 : /지침/.test(n) ? 2 : 3);
  const entries = [...files.entries()]
    .filter(([k, v]) => v.length && /\.(hwpx?|pdf|xlsx|zip)$/i.test(k))
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .slice(0, 8);
  const texts: string[] = [];
  for (const [k, v] of entries) {
    try {
      const t = await fileTextRaw(k, v, depth + 1);
      if (t) texts.push(t);
    } catch {
      /* 깨진 파일 하나는 건너뛴다 */
    }
  }
  return texts.length ? texts.join("\n") : null;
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
  "구분 성명 소속 비고 분야 연번 순번 예비 위원 위원장 내용 일정 기타 소계 합계 직위 직책 교수 대표 소장 건축사 기술사 공무원 성별 구조 조경 계획 도시 설비 전기 토목 소방 기계 실내 전문 전문가 건축계획 건축설계 시공 주소 연락처 이름 성함 공개 명단 심사 심사위원 기술 운영 간사 발주처 발주기관 민간 내부 외부 학계 업계 공공 부교수 정교수 조교수 대학원 이사 원장 회장 실장 부장 과장 팀장 국장 차장 주무관 사무관 서기관 상임 비상임 당연직 위촉직 금지 제출 접수 신청 결과 발표 전원 과반 결원 대체 순서 가나다 위촉 확정 구성 해당 기피 회피 제척 평가 투표 공모 공모안 참가 응모 개요 지하 지상 내역 사업명".split(" "),
);
const ORG_RE = /대학|건축|사무소|청$|시$|도$|군$|구청|공사$|공단|연구|ENG|엔지니어링|㈜|\(주\)|\(유\)|\(사\)|학과|학부|센터|협회|재단|디자인|주식회사|청사|위원회|국$|과$|부$|원$|소$|처$|실$/;
const STOP_RE = /기술\s*검토\s*위원|기술\s*위원|운영\s*위원|간사|\[별표|별표\s*\d|평가\s*(?:주안|항목|분야|기준)|심사\s*(?:기준|항목)|붙임\s*\d|배\s*점|감점|공통\s*사항|세부\s*사항/;
const REGION = new Set("서울 부산 대구 인천 광주 대전 울산 세종 경기 강원 충북 충남 전북 전남 경북 경남 제주 경상 전라 충청 전남광주".split(" "));
/** 이름이 아닌 낱말 꼴: 직위, 학교 줄임(○○대), 표 머리·평가 낱말 */
const NOT_NAME_RE = /(?:실장|과장|팀장|국장|부장|원장|처장|교수|사항|기준|항목|분야|위반|심사|검토|상한|비중|배점|감점|방법|구성|개요|면적|위치|지구|높이|대)$|및/;
/** 이름 칸 바로 옆의 직위 칸(hwp는 한 줄씩): 소속이 아니다 */
const TITLE_RE = /^(?:(?:겸임|명예|초빙|특임)?(?:정|부|조)?교수|건축사|기술사|구조기술사|대표(?:이사|건축사)?|소장|이사|원장|실장|본부장|센터장|책임연구원|연구위원|공무원|주무관|사무관|서기관|과장|팀장|국장)$/;

/** "유기표 (전북대학교 건축공학과 교수)" 같은 글머리 줄에서 소속만: 끝의 직위 낱말을 뗀다 */
function orgFromParen(v: string) {
  let o = v.trim();
  for (let k = 0; k < 2; k++) o = o.replace(/\s*(?:\S*교수|대표\S*|건축사|기술사|소장|이사|원장|팀장|과장|실장|센터장)$/, "").trim();
  return o.length >= 2 ? o : null;
}

/**
 * pdf에서 글자 사이가 벌어진 표 행("1 | 김 | 미 | 정 다 올 건 축 사 사 무 소 건 축 사 …")을 "김미정 | 다올건축사사무소"로 붙인다.
 * 이름 글자들이 칸으로 쪼개지고 마지막 글자가 소속 칸 앞에 붙는 꼴(2026-12-14 울산 중구 학성새벽시장 심사위원 변경 공고)
 */
export function joinSpacedRow(line: string): string {
  const cells = line.split("|").map((c) => c.trim());
  if (cells.length < 3 || !/^\d{1,2}$/.test(cells[0]) || !/^[가-힣]$/.test(cells[1])) return line;
  let k = 1;
  let name = "";
  while (k < cells.length && /^[가-힣]$/.test(cells[k])) name += cells[k++];
  const restCell = cells.slice(k).join(" ");
  // 나머지도 글자 사이가 벌어져 있어야(한 글자씩 띄운 글) 이 꼴로 본다
  if (!/^[가-힣]\s/.test(restCell)) return line;
  name += restCell[0];
  if (name.length < 2 || name.length > 4 || !nameOf(name, false)) return line;
  const rest = restCell.slice(1).replace(/\s+/g, "");
  const cut = rest.slice(2).search(/건축사(?!사무소)|대표|겸임|(?:정|부|조)?교수|기술사|소장|이사|원장/);
  const org = cut < 0 ? rest : rest.slice(0, cut + 2);
  return org ? `${name} | ${org}` : line;
}

// 분야 이름(둘을 붙여 쓴 "환경설비", "건축계획"도)
const FIELD_RE = /^(?:건축|구조|조경|도시|설비|전기|토목|소방|기계|실내|인테리어|환경|교통|계획|설계|시공|통신|에너지|전문분야|분야){1,3}$/;

/** 이름 칸인가. 표 머리에 "성명"이 보였으면 드문 성씨도 받는다(strict=false) */
function nameOf(cell: string, strict = true): string | null {
  const c = cell.trim();
  if (!/^[가-힣](?:\s?[가-힣]){1,3}$/.test(c)) return null;
  const n = c.replace(/\s/g, "");
  if (n.length < 2 || n.length > 4 || NOT_NAME.has(n) || REGION.has(n) || FIELD_RE.test(n) || ORG_RE.test(n) || (n.length >= 3 && NOT_NAME_RE.test(n))) return null;
  if (strict && !SURNAMES.has(n[0])) return null;
  return n;
}
/**
 * 이름인데 끝 글자가 기관·낱말 꼴이라 nameOf가 버리는 3글자 이름("김민국"·"김기준"). "성명" 머리가 있는 표에서
 * 바로 옆(다음 칸·다음 줄)이 소속일 때만 이름으로 받는다
 */
function looseName(cell: string | undefined): string | null {
  const n = (cell ?? "").trim();
  return /^[가-힣]{3}$/.test(n) && SURNAMES.has(n[0]) && !NOT_NAME.has(n) && !REGION.has(n) && !FIELD_RE.test(n) && !TITLE_RE.test(n) ? n : null;
}
export const orgOf = (cell: string | undefined) => {
  const c = (cell ?? "").trim();
  // "위원", "심사위원장" 같은 역할 칸은 소속이 아니다
  return c && c.length <= 60 && !FIELD_RE.test(c) && !TITLE_RE.test(c.replace(/\s+/g, "")) && !/^(?:예비)?(?:심사)?위원(?:장)?$/.test(c.replace(/\s+/g, "")) && !nameOf(c, false) && ORG_RE.test(c) ? c : null;
};

/** 이름을 이미 아는 명단(세움터)에서만 쓰는 너그러운 소속: 학교 줄임("경희대"·"경남과기대")과 공기업 약칭("LH")도 소속으로 본다 */
const orgLoose = (cell: string | undefined) => {
  const c = (cell ?? "").trim();
  return orgOf(c) ?? (/^[가-힣]{1,8}대$|^(?:LH|SH|GH|iH)$/i.test(c) ? c : null);
};

/** 한 구간(심사위원 낱말 뒤 최대 70줄)에서 이름을 모은다 */
function scan(lines: string[], from: number): DocJuror[] {
  const out: DocJuror[] = [];
  let reserveMode = false;
  let header = false; // "성명" 머리를 봤는가
  let orgAfter: boolean | null = null; // 소속 칸이 이름 칸 뒤에 있는가(머리로 판단)
  let tableRows = false; // 한 줄에 여러 칸인 표 행에서 이름을 읽었는가
  for (let i = from; i < Math.min(lines.length, from + 70); i++) {
    const line = lines[i].trim();
    // 글머리 명단: "- 유기표 (전북대학교 건축공학과 교수)", "※ 예비 심사위원 : 김종태 (유건축사사무소 대표이사)"
    const bullet = line.match(/^(?:[-·∙•○◦▪*]\s*|※\s*예비\s*(?:심사)?\s*위원\s*[:：]\s*)?([가-힣]{2,4})\s*\(([^()]{2,60})\)$/);
    if (bullet && nameOf(bullet[1], !header) && i > from) {
      if (/예비/.test(line)) reserveMode = true;
      out.push({ name: bullet[1], org: orgFromParen(bullet[2]), reserve: reserveMode });
      continue;
    }
    // 명단 표 칸 안의 메모("※위원장은 위원 중 호선으로 선출")는 안내문이 아니다: 바로 뒤 3줄 안에 이름이 또 나오면 계속 읽는다
    const noteInTable = /^※/.test(line) && lines.slice(i + 1, i + 4).some((l) => nameOf(l.trim(), true) || /^[\s【\[□■○◦●▣(<]*예비\s*(?:심사)?\s*위원\s*명단/.test(l));
    // 명단 뒤의 안내문("※ … 변경 선정", "4) 설계공모 참가자는 …")에서 멈춘다
    if (i > from && out.length && (STOP_RE.test(line) || /^[다라마바사아자차카타파하]\.\s/.test(line) || /^\d+\.\s+\S/.test(line) || (/^\d+\)\s+\S/.test(line) && line.length > 25) || (/^※/.test(line) && !noteInTable))) break;
    if (noteInTable) continue;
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
      // 이름 같은 칸이 여럿이면("심사방법 | 3 | 전북대학교 | 교수 | 김윤상", "든해구조 | 기술사 | 오숙경") 흔한 성씨로 시작하는 칸
      const ks = cells.map((c, j) => (nameOf(c, strict) ? j : -1)).filter((j) => j >= 0);
      let k = ks.find((j) => nameOf(cells[j], true)) ?? ks[0] ?? -1;
      let loose: string | null = null;
      if (k < 0 && header) {
        k = cells.findIndex((c, j) => looseName(c) && cells.some((o, m) => m !== j && orgOf(o)));
        loose = k >= 0 ? looseName(cells[k]) : null;
      }
      if (k < 0) continue;
      const org = cells.map((c, j) => (j === k ? null : orgOf(c))).find(Boolean) ?? null;
      out.push({ name: loose ?? nameOf(cells[k], strict)!, org, reserve: reserveMode || cells.some((c) => /예비/.test(c)) });
      tableRows = true;
    } else {
      // 한 줄에 칸이 여럿인 표(pdf·hwpx)에서 이미 이름을 읽었으면, 칸 하나짜리 줄은 표 밖의 글(줄바꿈된 안내문)이다
      if (tableRows) continue;
      const n = nameOf(line, strict) ?? (header && orgAfter === true && orgOf(lines[i + 1]) ? looseName(line) : null);
      if (!n) continue;
      // "든해구조 / 기술사 / 오숙경": 직위 칸 다음에 이름이 오면 이 줄은 (짧은) 소속 칸이다
      if (orgAfter === false && TITLE_RE.test((lines[i + 1] ?? "").trim().replace(/\s+/g, "")) && nameOf((lines[i + 2] ?? "").trim(), strict)) continue;
      // hwp는 칸이 한 줄씩: 이름 다음 한두 줄(소속·비고)에 "예비"가 있으면 예비 위원
      let rowReserve = false;
      for (let k = 1; k <= 2 && i + k < lines.length; k++) {
        if (nameOf(lines[i + k], strict)) break;
        if (/예비/.test(lines[i + k])) rowReserve = true;
      }
      if (orgAfter === true && i + 1 < lines.length) {
        // "성명 → 직위 → 소속" 순서(직위 칸이 사이에 낌): 직위 다음 줄이 소속
        if (TITLE_RE.test(lines[i + 1].trim().replace(/\s+/g, "")) && i + 2 < lines.length && !nameOf(lines[i + 2].trim(), strict)) {
          const o = lines[i + 2].trim();
          const isOrg = o && !/^\d+$|^예비|^※/.test(o) && o.length <= 60;
          out.push({ name: n, org: isOrg ? o : null, reserve: reserveMode || rowReserve });
          i += isOrg ? 2 : 1;
          continue;
        }
        // 머리가 "성명 → 소속" 순서면 다음 줄은 (짧은 회사 이름이라도) 소속 칸이다. 이름으로 다시 읽지 않게 건너뛴다
        const next = lines[i + 1].trim();
        const isOrg = next && !/^\d+$|^예비/.test(next) && next.length <= 60;
        out.push({ name: n, org: isOrg ? next : null, reserve: reserveMode || rowReserve });
        if (isOrg) i++;
        continue;
      }
      // 소속이 이름 앞이고 사이에 직위 칸이 끼면("전주대학교 / 교수 / 김준영") 두 줄 위까지 본다
      const prevTitle = TITLE_RE.test((lines[i - 1] ?? "").trim().replace(/\s+/g, ""));
      // 머리가 "소속 → 직위 → 성명"이면 두 줄 위는 짧은 회사 이름("든해구조")이라도 소속 칸
      const p2 = (lines[i - 2] ?? "").trim();
      const prev2 = !prevTitle ? null : (orgOf(p2) ?? (orgAfter === false && p2 && !/^\d+$|^예비|^※/.test(p2) && p2.length <= 60 ? p2 : null));
      out.push({ name: n, org: orgOf(lines[i + 1]) ?? orgOf(lines[i - 1]) ?? prev2, reserve: reserveMode || rowReserve });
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
  const lines = text.split(/\r?\n/).map(joinSpacedRow);
  let best: DocJuror[] = [];
  let bestScore = 0;
  for (let i = 0; i < lines.length; i++) {
    // 명단 제목: "심사위원 명단", "□ 심사위원 …", 또는 바로 아래(3줄 안)에 "성명" 머리가 있는 "3) 심사위원 선정 및 공개" 같은 줄
    if (!/심사\s*위원/.test(lines[i])) continue;
    const headerBelow = lines.slice(i + 1, i + 7).some((l) => /(?:^|\|)\s*(?:성\s*명|성\s*함|이\s*름)\s*(?:\||$)/.test(l));
    if (!/명단|□|■|◦|○/.test(lines[i]) && !headerBelow) continue;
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

/**
 * 이름은 이미 아는데(세움터 목록) 소속·예비 여부를 모를 때: 문서의 명단 표에서 그 이름들의 소속을 찾는다.
 * 1) 명단 표를 통째로 읽고(extractJurors) 이름이 같은 사람을 쓰고, 2) 못 찾은 이름은 그 이름이 칸으로 들어 있는 줄에서 기관 같은 칸을 찾는다.
 */
export function orgsForNames(text: string, names: string[]): DocJuror[] {
  const table = new Map(extractJurors(text).map((j) => [j.name, j]));
  const lines = text.split(/\r?\n/);
  return names.map((name) => {
    const hit = table.get(name);
    if (hit) return hit;
    for (let i = 0; i < lines.length; i++) {
      const cells = lines[i].split("|").map((c) => c.trim());
      const k = cells.findIndex((c) => c.replace(/\s/g, "") === name);
      if (k < 0) continue;
      const org = cells.map((c, j) => (j === k ? null : orgLoose(c))).find(Boolean) ?? (cells.length === 1 ? (orgLoose(lines[i + 1]) ?? null) : null);
      if (org) return { name, org, reserve: cells.some((c) => /예비/.test(c)) };
    }
    return { name, org: null, reserve: false };
  });
}

/* ---------------- 공모 개요·일정 읽기 ---------------- */

export interface DocInfo {
  method?: string;
  usage?: string;
  scaleM2?: number;
  constructCost?: number;
  siteArea?: number; // 대지면적(㎡)
  designFee?: number;
  location?: string;
  regEnd?: string;
  submitEnd?: string;
  reviewDate?: string;
  announceDate?: string;
  archAct?: string;
}

const compact = (v: string) => v.replace(/[\s·ㆍ]|및/g, "");
const USAGE_NAMES = Object.values(USAGE).sort((a, b) => b.length - a.length);
/**
 * 주용도를 건축법 용도 이름(세움터와 같은 표기)으로: "제1종근린생활시설(공공업무시설)" → "제1종 근린생활시설",
 * "교육 및 연구시설" → "교육연구시설". 글 안에서 가장 먼저 나오는 용도 이름을 쓰고, 용도 이름이 없으면 null(표 머리글·설명문 등)
 */
export function normalizeUsage(v: string): string | null {
  const c = compact(v).replace(/(^|[^종])근린생활시설/g, "$1제1종근린생활시설"); // "근린생활시설"만 적힌 경우
  let best: { n: string; at: number } | null = null;
  for (const n of USAGE_NAMES) {
    const at = c.indexOf(compact(n));
    if (at >= 0 && (!best || at < best.at)) best = { n, at };
  }
  return best?.n ?? null;
}

/**
 * 공고문·화면에 주용도가 없을 때 공모명으로 짐작하는 건축법 용도(심사위원·건축가 목록의 '카테고리' 빈칸 채우기, 2026-12-15).
 * 앞에 있는 규칙이 먼저. 아이디어·기획제안·조경 공모나 건물 용도 낱말이 없는 공모는 null.
 */
const TITLE_USAGE: [RegExp, string][] = [
  [/마스터플랜|아이디어|기본구상|기획제안|민간투자|조경설계|공원조성|가로조성/, ""],
  [/주차장|주차타워|차고지|공영차고|정비고/, "자동차관련시설"],
  [/주택|아파트|임대|행복주택|기숙사|관사|숙소|학사/, "공동주택"],
  [/청사/, "업무시설"],
  [/어린이집|복지관|경로당|노인|요양|장애인|아동|양육|돌봄|노유자|청소년센터|가족센터|키움센터/, "노유자시설"],
  [/병원|의료원|보건소|보건지소|치료센터|재활/, "의료시설"],
  [/도서관|학교|초등|중학|고등|유치원|대학|교육원|연수원|연구원|연구소|교사동|학생|교육|과학관|체험관/, "교육연구시설"],
  [/체육|수영장|운동장|스포츠|골프|빙상|테니스|축구|야구|씨름|사격|체력/, "운동시설"],
  [/수련원|수련관|유스호스텔|야영/, "수련시설"],
  [/마을회관|주민센터|행정복지센터/, "제1종 근린생활시설"],
  [/미술관|박물관|기념관|전시관|공연장|문화|아트|예술|극장|회관|컨벤션|전시|홍보관|역사관|기록관/, "문화 및 집회시설"],
  [/시장|상가|판매|물류/, "판매시설"],
  [/터미널|역사|환승|철도/, "운수시설"],
  [/호텔|숙박|게스트하우스/, "숙박시설"],
  [/화장장|장례|추모|봉안|납골|묘지/, "장례시설"],
  [/주민센터|행정복지센터|마을회관|커뮤니티센터|마을|파출소|지구대|치안센터|생활문화센터|공동이용시설/, "제1종 근린생활시설"],
  [/청사|사무소|소방|경찰|센터|오피스|창업|업무|지원시설/, "업무시설"],
  [/공장|산업|제조/, "공장"],
  [/창고|저장고|비축/, "창고시설"],
  [/자원순환|재활용|소각|폐기물|환경에너지/, "자원순환관련시설"],
];
export function usageFromTitle(title: string): string | null {
  const t = title.replace(/\s+/g, "");
  for (const [re, u] of TITLE_USAGE) if (re.test(t)) return u || null;
  return null;
}

/** "연면적" → 글자 사이 띄어쓰기를 허용하는 정규식("연 면 적"도 맞게) */
const keyRe = (w: string) => new RegExp(w.split("").map((c) => c.replace(/[()[\]]/g, "\\$&")).join("\\s*"));

/** 이름표 뒤의 값: 같은 줄(":" 또는 표 칸 "|" 뒤), 없으면 다음 줄(hwp 표). 같은 이름표가 여러 번 나오면 모두 */
function* valuesOf(lines: string[], keys: string[]): Generator<string> {
  for (const k of keys) {
    const re = keyRe(k);
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i]);
      if (!m) continue;
      // "공동응모 협정서 제출기간", "질의 회신" 같은 다른 일정의 이름표는 건너뜀
      if (/협정서|질의|회신|보완|공동\s*응모|실적|현장\s*설명/.test(lines[i].slice(Math.max(0, m.index - 15), m.index))) continue;
      let rest = lines[i].slice(m.index + m[0].length).replace(/^[\s:：|)\]○●▶-]*/, "");
      rest = rest.split(/\s○\s|\s-\s|\s※|\|/)[0].trim();
      if (rest && !/^\(?[가-힣]{1,4}\)?$/.test(rest)) yield rest.slice(0, 200);
      // 값이 없거나 짧은 꼬리("및 접수", "(건축)")뿐이면 다음 줄(hwp 표는 칸이 한 줄씩)
      if (rest.length <= 12 && !/\d/.test(rest)) {
        for (let j = i + 1; j <= i + 3 && j < lines.length; j++) {
          const t = lines[j].trim();
          if (!t || /^\([가-힣]{1,4}\)$/.test(t) || /^[-─━=_~·.\s]{4,}$/.test(t)) continue;
          // 다음 항목 이름표("바. 예정공사비 : …", "3. 일정")면 값이 아님
          if (/^(?:[가-하]|\d{1,2})[.)]\s/.test(t) || /^[^:：\d]{1,12}[:：]/.test(t)) break;
          const v = t.split(/\s○\s|\s※|\|/)[0].trim();
          if (v) yield v.slice(0, 200);
          break;
        }
      }
    }
  }
}

function money(v: string): number | null {
  const m = v.replace(/\\/g, "").match(/([\d,]+(?:\.\d+)?)\s*(억|백만|천)?\s*원/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, "")) * ({ 억: 1e8, 백만: 1e6, 천: 1e3 }[m[2] as "억"] ?? 1);
  return Number.isFinite(n) && n >= 1e6 ? Math.round(n) : null;
}
function area(v: string): number | null {
  const m = v.match(/([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|m²|제곱미터)/);
  const n = m ? Number(m[1].replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n >= 10 ? n : null;
}
/** 값 안의 날짜들. which: 첫 날짜 또는 마지막 날짜. 시각이 있으면 붙인다 */
function dateIn(v: string, which: "first" | "last", withTime: boolean): string | null {
  const ds = [...v.matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g)];
  if (!ds.length) return null;
  const d = which === "first" ? ds[0] : ds[ds.length - 1];
  const day = `${d[1]}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}`;
  if (!withTime) return day;
  // 그 날짜 뒤(다음 날짜 전)의 마지막 시각: "09:00~17:00" → 17:00
  const after = v.slice(d.index! + d[0].length).split(/20\d{2}\s*[.\-/년]/)[0];
  const ts = [...after.matchAll(/(\d{1,2}):(\d{2})/g)];
  const t = ts[ts.length - 1];
  return t ? `${day} ${t[1].padStart(2, "0")}:${t[2]}` : day;
}

function first<T>(lines: string[], keys: string[], parse: (v: string) => T | null): T | undefined {
  for (const v of valuesOf(lines, keys)) {
    const r = parse(v);
    if (r != null) return r;
  }
  return undefined;
}

/**
 * 공고문·지침서에서 공모 개요(방식·주용도·연면적·공사비·설계비·위치)와 일정(참가등록·제출 마감, 심사일, 결과 발표)을 읽는다.
 * 조달청 양식("마. 주용도 :", "참가등록 마감일시 :")과 지자체 표("항목 | 내용 |", hwp는 칸이 한 줄씩) 모두.
 */
export function extractInfo(text: string): DocInfo {
  const lines = text.split(/\r?\n/);
  const out: DocInfo = {};
  const m =
    first(lines, ["공모방식", "설계공모방식", "설계공모방법"], (v) => (/제안/.test(v) ? "제안" : /일반/.test(v) ? "일반" : null)) ??
    (text.match(/본\s*설계\s*공모는\s*[‘'"「]?\s*(일반|제안)/)?.[1] as string | undefined);
  if (m) out.method = m;
  out.usage = first(lines, ["주용도", "주요용도", "건축용도", "주요시설"], (v) => {
    const t = v.replace(/^[:\s]+/, "").trim();
    if (!t || t.length > 60 || /^\(|참조|따름|별첨|평가|해당|경우|여부|합니다|입니다|공사비|면적|원\s*\(/.test(t)) return null;
    return normalizeUsage(t);
  });
  out.scaleM2 = first(lines, ["건축연면적", "연면적", "사업규모", "시설규모", "건축규모"], (v) => (/이상|이하|미만|초과|내외/.test(v) ? null : area(v)));
  out.siteArea = first(lines, ["대지면적", "부지면적", "사업부지면적"], (v) => (/이상|이하|미만|초과|내외/.test(v) ? null : area(v)));
  out.constructCost = first(lines, ["예정공사비", "추정공사비", "예정총공사비", "시설공사비", "총공사비"], money);
  out.designFee = first(lines, ["예정설계용역비", "예정설계비", "설계용역비", "예정용역금액", "설계비"], money);
  out.location = first(lines, ["대지위치", "부지위치", "사업위치", "현장위치"], (v) => {
    const t = v.trim();
    return t.length >= 6 && t.length <= 80 && /[가-힣]+(?:시|군|구|도|읍|면|동|리|로|길)(?:\s|\d|$)/.test(t) && !/면적|위치$/.test(t) ? t : null;
  });
  const dated = (which: "first" | "last", withTime: boolean) => (v: string) => (/20\d{2}\s*[.\-/년]/.test(v.slice(0, 60)) ? dateIn(v, which, withTime) : null);
  out.regEnd = first(lines, ["참가등록마감일시", "참가등록마감", "참가신청(등록)", "참가신청", "참가등록", "응모신청"], dated("first", true));
  out.submitEnd = first(lines, ["제출기간", "작품제출", "제안서제출", "공모안제출", "작품접수", "제출마감"], dated("last", true));
  out.reviewDate = first(lines, ["심사일시", "발표및작품심사", "작품심사", "제안서발표심사", "심사일"], dated("first", false));
  out.announceDate = first(lines, ["심사결과발표", "당선작발표", "입상작발표", "결과발표(예정)"], dated("first", false));
  // 사업범위(신축·증축·리모델링 …): '사업범위·건축행위' 칸, 없으면 문서 맨 앞(공고 제목)
  out.archAct =
    first(lines, ["사업범위", "건축행위", "사업유형", "사업구분", "공사종류", "공사구분", "사업내용"], (v) => archActFromText(v.slice(0, 80))) ??
    archActFromText(lines.filter((l) => l.trim()).slice(0, 6).join(" ").slice(0, 300)) ??
    undefined;
  for (const k of Object.keys(out) as (keyof DocInfo)[]) if (out[k] == null) delete out[k];
  // 설계비가 공사비보다 크면 잘못 읽은 것
  if (out.designFee && out.constructCost && out.designFee >= out.constructCost) delete out.designFee;
  return out;
}
