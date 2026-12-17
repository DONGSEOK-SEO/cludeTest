// 심사결과(의결서) 글자에서 참가 사무소 이름을 뽑는다. 글자 있는 PDF(unpdf)와 OCR 글자 모두 줄 단위로 읽는다.
// - 표는 칸마다 줄이 바뀌거나(OCR) 한 줄에 순위·등록번호·심사번호·업체명이 붙어 나온다(PDF 글자). 둘 다 칸을 나눈 뒤 번호를 지우고 이름만 남긴다
// - 의결서 아래쪽 심사위원 서명 표(소속에 '○○건축사사무소'가 있음)는 '위와 같이 심사 의결함' 같은 줄에서 끊는다
// - 공동 응모("A + B", "A, B")는 따로 센다
// 서버 전용 모듈을 쓰지 않아 시험 스크립트에서 바로 부를 수 있다.

const CORP = /\(주\)|㈜|주식회사|\(유\)|유한회사|\(합\)|합자회사|\(사\)|\(재\)/g;
/** kira.ts nameKey와 같은 규칙 */
export const entrantKey = (s: string) => s.replace(CORP, "").replace(/[^0-9A-Za-z가-힣]/g, "").toLowerCase();

/** 여기서부터는 심사위원 서명·소속 표 */
const CUT = /위\s*와\s*같\s*이|소\s*속\s*[|│\s]*성\s*명|성\s*명\s*[|│\s]*서\s*명|심사\s*위원\s*(?:장)?\s*[:：]?\s*\(?\s*서\s*명|심사\s*위원\s*명\s*단/;
/** 사무소 이름에 흔한 낱말 */
const OFFICEISH = /건축|아키텍|architect|디자인|design|studio|스튜디오|엔지니어링|engineering|파트너스|partners|설계|도시|공간|랩|lab|atelier|아뜰리에|아틀리에/i;
/** 사무소 이름이 아닌 칸(머리글·공모명·일시 등) */
const NOT_NAME = /공모|사업|건립|신축|증축|개축|리모델링|일\s*시|장\s*소|심\s*사|업체\s*명|공동\s*응모|응모\s*자|참가\s*자|참가\s*등록|등록\s*번호|비\s*고|구\s*분|발주|위원|합\s*계|총\s*점|점\s*수|평\s*가|투\s*표|결\s*과|작품\s*명/;
/** 칸 앞뒤의 순위·상 이름·등록번호·숫자 */
const AWARD_WORDS = /당\s*선\s*작?|우\s*수\s*작|가\s*작|입\s*선|장\s*려\s*상?|미\s*입\s*상|입\s*상\s*작?|\d+\s*등\s*작?|\d+\s*위|순\s*위/g;
const REG_NO = /[A-Za-z×%*]{1,5}\s*[-–]\s*\d{2,6}|\b[A-Z]{2,5}\d{2,6}\b/g;

/** 응모 형태 꼬리표: [단독응모]·(공동응모) 등. 건축HUB 의결서가 사무소 이름 뒤에 붙인다 */
export const stripEntryTag = (name: string) => name.replace(/[[(（]\s*(?:단독|공동)\s*응모\s*[\])）]/g, " ").replace(/\s+/g, " ").trim();

function cleanCell(cell: string) {
  return stripEntryTag(cell)
    .replace(/㈜/g, "(주)")
    .replace(/\(\s*주\s*\)/g, "(주)")
    .replace(REG_NO, " ")
    .replace(AWARD_WORDS, " ")
    .replace(/^[\s\d.,:;\-–·*[\]]+(?=[(가-힣A-Za-z])/, "")
    .replace(/(?<=[가-힣A-Za-z)])[\s\d.,:;\-–·*]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 의결서 글자 → 참가 사무소 이름(나온 순서, 중복 없음).
 * exclude: 빼야 할 이름의 entrantKey(그 공모 심사위원 소속 등)
 */
export function parseEntrants(text: string, exclude: Set<string> = new Set()): string[] {
  const cut = text.search(CUT);
  const body = cut > 0 ? text.slice(0, cut) : text;
  const out = new Map<string, string>();
  for (const line of body.split(/\r?\n/)) {
    for (const raw of line.split(/\s*[|│┃]\s*|\t|\s{3,}/)) {
      // 공동 응모는 나눈다. '·'는 이름 안에도 쓰여서 나누지 않는다
      for (const part of raw.split(/\s*[+,＋]\s*|\s+&\s+|\s*\/\s*/)) {
        const name = cleanCell(part);
        if (name.length < 3 || name.length > 40) continue;
        if (!/[가-힣A-Za-z]{2}/.test(name) || !OFFICEISH.test(name) || NOT_NAME.test(name)) continue;
        // 사무소 이름 꼴: '건축사사무소'·'건축'·영문 회사명 등이 있고, 문장이 아닌 것
        if (/[.?!]$|습니다|함$|임$/.test(name) || name.split(" ").length > 5) continue;
        const key = entrantKey(name);
        if (key.length < 2 || exclude.has(key) || out.has(key)) continue;
        out.set(key, name);
        if (out.size >= 80) return [...out.values()];
      }
    }
  }
  return [...out.values()];
}
