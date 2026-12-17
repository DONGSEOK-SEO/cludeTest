// 건축HUB 심사의견서 글자(PDF 글자·OCR)를 읽기 좋은 마크다운으로 바꾼다(2026-12-17).
// 원문은 DB(hub_opinion)에 그대로 두고, 화면에 보일 때만 바꾼다 → 규칙을 고치면 바로 모든 공모에 반영된다.
// - 쪽 머리·꼬리(인쇄 시각, '심사위원별 심사의견', 주소, 쪽 번호, 날짜·서명)를 지운다
// - 심사위원마다 제목(### 이름 심사위원), 심사번호마다 굵은 줄(**작품 1 · 당선작**)
// - PDF 줄바꿈으로 끊긴 문장을 잇고, '-'·'•'·'○' 글머리는 목록으로

const NOISE: RegExp[] = [
  /^\d{2}\.\s*\d{1,2}\.\s*\d{1,2}\.?\s*(오[전후]\s*\d{1,2}:\d{2})?$/, // 브라우저 인쇄 시각 "26. 11. 13. 오후 3:04"
  /^심사위원별\s*심사\s*의견(서)?$/,
  /^설계공모\s*진행\s*관리$/,
  /^https?:\/\//,
  /^\d{1,3}\s*\/\s*\d{1,3}$/, // 쪽 번호 1/6
  /^-?\s*\d{1,3}\s*-?$/, // 외톨이 숫자
  /^\(?\s*서\s*명\s*\)?$/,
  /^\(?\s*인\s*\)?$/,
  /^[-–—•·°ㄱ/\\|_.,:;*~'"`]+$/, // 기호만
  /^(심사\s*)?의견서$/,
  /^평가\s*사유서$/,
  /^\[서식\s*\d+\]/,
  /^세부\s*평가\s*내(용)?$/,
  /^(사업명|공모명|과업명|공모\s*과제명)\s*[:：]/,
  /^[A-Za-z]$/, // 표 칸에서 떨어진 작품 기호
  /^입상\s*작품$/,
  /^작품명$/,
  /^심사\s*번호$/,
  /^※/,
  /^□\s*공모명/,
  /^ㅇ\s*심사안건/,
  /귀하$/,
  /^년\s*\d{1,2}\s*월\s*\d{1,2}\s*일/, // 줄이 갈라진 날짜 "2025 / 년 10 월 1 일"
  /^\d{4}\s*[년.]\s*\d{1,2}\s*[월.]\s*\d{1,2}\s*일?\s*(\(\s*[월화수목금토일]\s*\))?\.?$/, // 날짜(서명 줄)
];

const AWARD_ONLY = /^(당선작?|우수작?|가작\s*\d?|장려작?|입선작?|입상작?|\d\s*(위|등)작?|최우수작?|\d\s*등작\s*\(?\s*가작\s*\)?)$/;
const ENTRY = /^심사\s*번호\s*[:：]?\s*(\d{1,3})(?!\d)\s*(\[\s*([^\]]+?)\s*\])?\s*(.*)$/;
const BULLET = /^([-–•·○◦▪■□◎●※]|\d{1,2}\)|[①-⑳]|[가-하]\.)\s*/;
const NUMBERED = /^\d{1,2}\.\s*(?=[가-힣A-Za-z(])/; // "1. 다목적 강당…" (날짜 "2025. 10."는 아님)
const LETTER_ENTRY = /^(?:작품|안)\s*([A-Z]|[가-하]|\d{1,2})\s*[:：]?$/;
const SENT_END = /[.。!?]$|(함|임|됨|음|람|봄|짐|요\.|다\.)$/;
const HANGUL_END = /[가-힣]$/;
// 마침표 없이 한 줄씩 쓴 평가 항목의 끝말("…동선 우수", "…계획 필요")
const ITEM_END = /(우수|필요|양호|미흡|부족|적절|탁월|아쉬움|좋음|돋보임|요망|권장|바람직|긍정적|부정적|불리|유리|명확|합리적|효율적)$/;
const PARTICLE_START = /^[이가을를은는의에도로와과만][\s,.]/;
const HANGUL_START = /^[가-힣]/;

/** 쪽 글자에서 심사위원 이름 찾기: 아는 명단에서 이 쪽에 나온 사람이 한 명이면 그 사람, 아니면 '심사위원' 다음 줄의 이름 */
/** OCR로 한 글자 틀린 이름을 아는 명단 이름으로(같은 길이, 한 글자만 다를 때) */
function fixName(name: string, known: string[]): string | null {
  const exact = known.find((k) => k.replace(/\s+/g, "") === name);
  if (exact) return exact;
  const near = known.filter((k) => {
    const a = k.replace(/\s+/g, "");
    if (a.length !== name.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== name[i]) d++;
    return d === 1;
  });
  return near.length === 1 ? near[0] : null;
}

function judgeOf(lines: string[], known: string[]): string | null {
  const body = lines.join("\n").replace(/\s+/g, "");
  const hits = known.filter((n) => n.length >= 2 && body.includes(n.replace(/\s+/g, "")));
  // 머리 패턴: "심사위원" 단독 줄 다음 줄이 이름, 또는 "심사위원 : 이름" 이 심사번호보다 앞에
  for (let i = 0; i < lines.length; i++) {
    if (ENTRY.test(lines[i])) break;
    const m = lines[i].match(/^심사\s*위원\s*[:：]?\s*([가-힣]{2,4})?$/);
    if (!m) continue;
    const name = m[1] ?? (lines[i + 1]?.match(/^([가-힣]{2,4})$/)?.[1] ?? null);
    if (name) return fixName(name, known) ?? name;
  }
  if (hits.length === 1) return hits[0];
  // 꼬리 서명 "심사위원 : 이름"
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^심사\s*위원\s*[:：]?\s*([가-힣]{2,4})(\s|$)/);
    // 꼬리 서명은 OCR이 서명 글씨까지 읽어 틀리기 쉬워, 명단과 맞거나 세 글자일 때만 쓴다
    if (m) return fixName(m[1], known) ?? (m[1].length === 3 ? m[1] : null);
  }
  return null;
}

function isSignature(line: string) {
  if (/^심사\s*위원\s*[:：]?\s*[가-힣]{2,4}\s*[(（]/.test(line)) return true; // "심사위원 박상옥 (서명)"
  return /^심사\s*위원\s*[:：]?\s*([가-힣]{1,4}\s*){0,4}(\(?서명\)?|\(?인\)?)?\s*[A-Za-z]*$/.test(line) || /^심사\s*위원\s*[:：]?$/.test(line);
}

// 마크다운 기호로 읽히지 않게("1. "은 숫자 뒤 점을 막아야 번호 목록이 안 됨)
const esc = (s: string) =>
  s
    .replace(/([*_`\\[\]<>])/g, "\\$1")
    .replace(/^(#+|>|[-+])(\s)/, "\\$1$2")
    .replace(/^(\d+)\.(\s)/, "$1\\.$2");
// 문단이 길고 문장이 여럿이면 문장마다 항목으로 나눈다
const SENT_SPLIT = /(?<=(?:음|함|임|됨|다|요|짐|봄|람)\.)\s+(?=\S)/;
const CONT_END = /(습니다|입니다|합니다|됩니다|보입니다|바랍니다|있음|없음)\.?$/;

/** 한 묶음(심사위원 한 명) 본문 줄들 → 마크다운 줄들 */
function bodyMarkdown(lines: string[]): string[] {
  const out: string[] = [];
  // 이 사람 서류의 보통 줄 길이(긴 줄 기준). 이보다 한참 짧은 줄 뒤에서 끊기면 줄바꿈이 아니라 항목 끝으로 본다
  const lens = lines.map((l) => l.replace(/\s+/g, " ").trim().length).filter((n) => n > 10).sort((a, b) => a - b);
  const width = lens.length >= 4 ? lens[Math.floor(lens.length * 0.85)] : 0;
  let lastLen = 0;
  let para: string | null = null; // 이어 붙이는 중인 문단
  let bullet = false;
  let pendingAward: string | null = null;
  const flush = () => {
    const t = para?.trim();
    if (t && !bullet && t.length > 160) {
      const parts = t.split(SENT_SPLIT).filter(Boolean);
      if (parts.length >= 3) {
        if (out.length && out[out.length - 1] !== "" && !out[out.length - 1].startsWith("- ")) out.push("");
        for (const p of parts) out.push(`- ${esc(p.trim())}`);
        para = null;
        return;
      }
    }
    if (t) out.push((bullet ? "- " : "") + esc(t));
    para = null;
    bullet = false;
  };
  const emitHead = (h: string) => {
    flush();
    if (out.length && out[out.length - 1] !== "") out.push("");
    out.push(h);
  };
  // "…좋습니다. 작품 G" 처럼 줄 끝에 붙은 작품 기호는 따로 떼어 낸다
  const split = lines.flatMap((l) => {
    const m = l.match(/^(.{6,}?)\s+((?:작품|안)\s*[A-Z])$/);
    return m ? [m[1], m[2]] : [l];
  });
  for (const raw of split) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const le = line.match(LETTER_ENTRY);
    if (le) {
      flush();
      const last = out[out.length - 1];
      if (last && /^\*\*작품 .+\*\*$/.test(last)) out[out.length - 1] = `${last.slice(0, -2)}, 작품 ${le[1]}**`;
      else emitHead(`**작품 ${le[1]}**`);
      pendingAward = null;
      continue;
    }
    const prevLen = lastLen;
    lastLen = line.length;
    const em = line.match(ENTRY);
    if (em) {
      const award = em[3] ? ` · ${em[3].replace(/\s+/g, "")}` : "";
      const head = `작품 ${em[1]}${award}`;
      flush();
      const last = out[out.length - 1];
      // 앞 작품 제목 뒤에 글이 없으면(두 작품을 한 번에 평가) 제목을 합친다
      if (last && /^\*\*작품 .+\*\*$/.test(last)) out[out.length - 1] = `${last.slice(0, -2)}, ${head}**`;
      else emitHead(`**${head}**`);
      pendingAward = null;
      if (em[4]) {
        para = em[4];
        bullet = false;
      }
      continue;
    }
    if (AWARD_ONLY.test(line.replace(/\s+/g, ""))) {
      // 표 모양 서류의 '당선작·우수·가작' 칸 이름: 뒤에 글이 올 때만 제목으로
      flush();
      pendingAward = line.replace(/\s+/g, "");
      continue;
    }
    if (pendingAward) {
      emitHead(`**${pendingAward}**`);
      pendingAward = null;
    }
    const bm = line.match(BULLET) ?? line.match(NUMBERED);
    if (bm && line.length > bm[0].length) {
      flush();
      if (out.length && out[out.length - 1].startsWith("**")) out.push("");
      para = NUMBERED.test(line) && !BULLET.test(line) ? line.replace(/^(\d{1,2})\.\s*/, "$1. ") : line.slice(bm[0].length);
      bullet = true;
      continue;
    }
    if (para === null) {
      para = line;
      continue;
    }
    if (SENT_END.test(para) && line.length > 6 && !/^[가-힣]{1,3}[.]?$/.test(line)) {
      // 앞 줄이 문장 끝: 글머리 목록 안이면 같은 항목을 끝내고, 아니면 새 문단
      flush();
      if (!bullet && out.length && !out[out.length - 1].startsWith("- ") && out[out.length - 1] !== "") out.push("");
      para = line;
      continue;
    }
    const cont = line.length <= 8 || PARTICLE_START.test(line) || CONT_END.test(line) && line.length <= 14;
    if (!cont && ((width && prevLen < width * 0.7 && !/[,(·]$/.test(para)) || ITEM_END.test(para))) {
      // 짧은 줄 다음 줄: 낱말 목록처럼 한 줄씩 쓴 의견 → 항목으로 나눈다
      bullet = true;
      flush();
      para = line;
      bullet = true;
      continue;
    }
    // PDF 줄바꿈 잇기: 한글끼리는 붙이고(낱말 중간에서 끊긴 경우가 많음), 나머지는 띄어 쓴다
    para += HANGUL_END.test(para) && HANGUL_START.test(line) ? line : ` ${line}`;
  }
  flush();
  // 연속 빈 줄 정리, 목록 앞뒤 빈 줄
  const fixed: string[] = [];
  for (const l of out) {
    if (l === "" && (fixed.length === 0 || fixed[fixed.length - 1] === "")) continue;
    if (l.startsWith("- ") && fixed.length && fixed[fixed.length - 1] !== "" && !fixed[fixed.length - 1].startsWith("- ")) fixed.push("");
    if (!l.startsWith("- ") && l !== "" && fixed.length && fixed[fixed.length - 1].startsWith("- ")) fixed.push("");
    fixed.push(l);
  }
  while (fixed.length && fixed[fixed.length - 1] === "") fixed.pop();
  return fixed;
}

/**
 * 심사의견서 글자 → 마크다운.
 * known: 그 공모 심사위원 이름(쪽마다 누구 의견인지 맞출 때 씀)
 */
export function opinionMarkdown(text: string, known: string[] = []): string {
  const pages = text.split(/\n\s*\n/);
  type Block = { judge: string | null; lines: string[] };
  const blocks: Block[] = [];
  for (const page of pages) {
    // 줄 앞 글머리는 떼고 잡음인지 본다, 줄 끝에 떨어져 붙은 연도("…아쉽습니다. 2025")는 지운다
    const all = page
      .split("\n")
      .map((l) => l.trim().replace(/(?<=[.다음함])\s+20\d{2}$/, ""))
      .filter(Boolean);
    const bare = (l: string) => l.replace(/^[-–•·○]\s*/, "");
    const judge = judgeOf(all, known);
    // 쪽 꼬리(날짜 뒤 서명·이름 줄)와 잡음 줄 빼기
    const lines: string[] = [];
    let tail = false;
    for (let i = 0; i < all.length; i++) {
      const l = all[i];
      if (NOISE[NOISE.length - 1].test(l)) {
        tail = true; // 날짜가 나오면 그 뒤는 서명 영역
        continue;
      }
      if (tail) {
        if (ENTRY.test(l)) tail = false;
        else if (l.length <= 20 || isSignature(l)) continue;
        else tail = false;
      }
      if (NOISE.some((r) => r.test(bare(l)))) continue;
      if (isSignature(bare(l))) continue;
      // 머리 "심사위원" 다음 이름 줄
      if (judge && l.replace(/\s+/g, "") === judge.replace(/\s+/g, "") && i > 0 && /^심사\s*위원/.test(all[i - 1])) continue;
      lines.push(l);
    }
    if (!lines.length) continue;
    const prev = blocks[blocks.length - 1];
    // 이름을 못 찾은 쪽은 앞 쪽(같은 사람 의견이 넘어온 경우)에 붙인다
    if (prev && (judge === null || judge === prev.judge)) prev.lines.push(...lines);
    else blocks.push({ judge, lines });
  }
  const md: string[] = [];
  let unnamed = 0;
  for (const b of blocks) {
    const body = bodyMarkdown(b.lines);
    if (!body.length) continue;
    if (blocks.length > 1 || b.judge) md.push(`### ${b.judge ? `${b.judge} 심사위원` : `심사위원 ${++unnamed}`}`, "");
    md.push(...body, "");
  }
  return md.join("\n").trim();
}
