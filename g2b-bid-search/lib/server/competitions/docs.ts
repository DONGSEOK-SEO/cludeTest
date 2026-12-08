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
