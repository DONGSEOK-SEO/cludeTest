// 설계공모 수집 (관리용, Authorization: Bearer CRON_SECRET). 처음 채울 때 남은 것이 0이 될 때까지 여러 번 부르면 된다.
// 본문(선택): {"g2bDays": 90, "g2bApiDays": 14, "skipHub": false}
// 나라장터 공고만 지난 기간까지 다시 채울 때: {"g2bApiDays": 200, "skipHub": true}
// 나라장터 심사위원(첨부 공고문)만 이어서 채울 때: {"g2bApiDays": 0, "skipHub": true, "skipEais": true}
// 프로젝트 서울(서울시 공모)만 건너뛸 때: "skipSeoul": true
// 스코어러 플러스에서 모았던 공모를 지울 때(한 번): "purgePlus": true
// 세움터 공고 상세(심사위원 소속·2등 이하 입상작)만 몰아서 채울 때: {"g2bApiDays": 0, "skipHub": true, "skipEais": true, "skipSeoul": true, "eaisDocsSec": 0, "g2bWinnerDays": 0, "eaisDetailSec": 220}
// 세움터 심사위원 소속(첨부 pdf)만 몰아서 채울 때: {"g2bApiDays": 0, "skipHub": true, "skipEais": true, "skipSeoul": true, "eaisDocsSec": 220}
// 명단 읽는 규칙을 고친 뒤 처음부터 다시 읽을 때: 위에 "rereadG2bJurors": true 추가(첫 호출에만)
// 명단을 못 찾은 나라장터 공모만 다시 읽을 때: "retryG2bNoJurors": true (첫 호출에만)
// 나라장터 공고를 몇 년 전까지 채울 때(1년씩 거꾸로, 끊기면 결과의 g2b.api.reached 하루 전을 다음 g2bUntil로):
//   {"g2bApiDays": 365, "g2bUntil": "2024-12-31", "skipHub": true, "skipEais": true, "skipSeoul": true, "eaisDetailSec": 0, "eaisDocsSec": 0, "g2bWinnerDays": 0}
// 프로젝트 서울 상세(주용도·규모 등)를 모두 다시 읽을 때: {"g2bApiDays": 0, "skipHub": true, "skipEais": true, "rereadSeoul": true}
// 나라장터 당선작(조달청 낙찰정보)을 지난 기간까지 찾을 때: {"g2bApiDays": 0, "skipHub": true, "skipEais": true, "skipSeoul": true, "g2bWinnerDays": 200}
// 건축HUB 심사결과서류(참가 사무소·심사의견 PDF)만 몰아서 받을 때: {"g2bApiDays": 0, "skipEais": true, "skipSeoul": true, "eaisDocsSec": 0, "eaisDetailSec": 0, "g2bWinnerDays": 0, "hubResultsSec": 180}
// 심사평(심사의견 PDF 글자, 스캔본은 GOOGLE_VISION_KEY 로 OCR)만 몰아서: 위 본문에 "hubResultsSec": 0, "hubOpinionsSec": 220
// 잘못 읽힌 나라장터 공모 몇 건만 명단을 지우고 다시 읽을 때: "rereadG2bIds": [613, 7073]
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { runCollect } from "@/lib/server/competitions/jobs";

export const maxDuration = 300;

export async function POST(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { g2bDays?: number; g2bApiDays?: number; skipHub?: boolean; skipEais?: boolean; rereadG2bJurors?: boolean; retryG2bNoJurors?: boolean; rereadG2bIds?: number[]; skipSeoul?: boolean; purgePlus?: boolean; eaisDocsSec?: number; eaisDetailSec?: number; g2bWinnerDays?: number; g2bUntil?: string; rereadSeoul?: boolean; hubResultsSec?: number; hubOpinionsSec?: number };
  const g2bDays = Number.isFinite(b.g2bDays) ? Math.min(365, Math.max(7, Number(b.g2bDays))) : 90;
  const g2bApiDays = Number.isFinite(b.g2bApiDays) ? (Number(b.g2bApiDays) <= 0 ? 0 : Math.min(365, Math.max(7, Number(b.g2bApiDays)))) : 14;
  const result = await runCollect({ budgetMs: 240_000, kind: "manual", g2bDays, g2bApiDays, skipHub: b.skipHub === true, skipEais: b.skipEais === true,
    rereadG2bJurors: b.rereadG2bJurors === true, retryG2bNoJurors: b.retryG2bNoJurors === true,
    rereadG2bIds: Array.isArray(b.rereadG2bIds) ? b.rereadG2bIds.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50) : [], skipSeoul: b.skipSeoul === true, purgePlus: b.purgePlus === true,
    g2bUntil: typeof b.g2bUntil === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(b.g2bUntil) ? b.g2bUntil.replaceAll("-", "") : "", // 안쪽 날짜 계산은 YYYYMMDD
    rereadSeoul: b.rereadSeoul === true,
    g2bWinnerDays: Number.isFinite(b.g2bWinnerDays) ? Math.min(365, Math.max(0, Math.floor(Number(b.g2bWinnerDays)))) : 21,
    eaisDocsMs: Number.isFinite(b.eaisDocsSec) ? Math.min(230, Math.max(0, Number(b.eaisDocsSec))) * 1000 : 50_000,
    hubResultsMs: Number.isFinite(b.hubResultsSec) ? Math.min(230, Math.max(0, Number(b.hubResultsSec))) * 1000 : 25_000,
    hubOpinionsMs: Number.isFinite(b.hubOpinionsSec) ? Math.min(230, Math.max(0, Number(b.hubOpinionsSec))) * 1000 : 0,
    eaisDetailMs: Number.isFinite(b.eaisDetailSec) ? Math.min(230, Math.max(0, Number(b.eaisDetailSec))) * 1000 : 60_000,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 207 });
}
