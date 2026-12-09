// 사업범위(건축행위: 신축·증축·개축·리모델링 …). 건축HUB만 이 값을 주고 세움터·나라장터·프로젝트 서울은 주지 않아서,
// 공모명에 쓰인 낱말로 채운다. 스코어러도 같은 칸을 "증축, 리모델링"처럼 여러 개 이어서 보여 준다.

const ORDER = ["신축", "증축", "개축", "재축", "대수선", "리모델링", "용도변경"] as const;

const RULES: [RegExp, (typeof ORDER)[number][]][] = [
  // "증·개축", "증개축", "증.개축"
  [/증\s*[·ㆍ.,/]?\s*개축/, ["증축", "개축"]],
  [/신축|신설|건립|설립/, ["신축"]],
  [/증축/, ["증축"]],
  [/개축/, ["개축"]], // "공간재구조화"는 건축HUB에서도 개축·증축·리모델링이 섞여 있어 넣지 않는다
  [/재축/, ["재축"]],
  [/대수선/, ["대수선"]],
  [/리모델링|그린\s*리모델링|새단장|개보수|환경\s*개선/, ["리모델링"]],
  [/용도\s*변경/, ["용도변경"]],
];

/**
 * 공모명(또는 공고문 앞부분)에서 사업범위를 뽑는다. 없으면 null.
 * 예) "천안시 광덕면 기초생활거점조성(증축, 리모델링)" → "증축, 리모델링"
 *     "(가칭)도일중 신축 설계공모" → "신축"
 * "건립·설립"은 새로 짓는 경우가 대부분이라 신축으로 보되, 증축·개축 같은 낱말이 같이 있으면 그쪽만 쓴다.
 */
export function archActFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, " ");
  const found = new Set<string>();
  for (const [re, acts] of RULES) if (re.test(t)) acts.forEach((a) => found.add(a));
  // 건립·설립·신설과 증축 같은 낱말이 같이 있으면 신축은 뺀다(단 "신축"이라고 직접 쓴 경우는 둔다)
  if (found.has("신축") && found.size > 1 && !/신축/.test(t)) found.delete("신축");
  const out = ORDER.filter((a) => found.has(a));
  return out.length ? out.join(", ") : null;
}
