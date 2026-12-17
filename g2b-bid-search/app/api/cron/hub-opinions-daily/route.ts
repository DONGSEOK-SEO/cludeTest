// 매일 예약 실행(07:00 KST): 건축HUB 심사결과서류 목록을 받고(최대 100초), 심사평(심사의견 PDF)을 글자로 저장하고, 스캔본 의결서의 참가 사무소를 채운다(약 4분).
// 스캔본은 GOOGLE_VISION_KEY 가 있을 때만 OCR하고, 달마다 무료 쪽수(ocr.ts OCR_MONTHLY_PAGES) 안에서만 쓴다. 할 일이 없으면 바로 끝난다.
import { NextResponse } from "next/server";
import { checkSecret } from "@/lib/server/contracts/jobs";
import { HubClient } from "@/lib/server/competitions/hub";
import { collectHubOpinions, collectHubResults, fillEntryCounts } from "@/lib/server/competitions/hubResults";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!checkSecret(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const hub = new HubClient();
    await hub.open();
    const started = Date.now();
    // 서류 목록(hub_result)을 먼저 받는다. 매일 수집(competitions-daily)은 건축HUB 시간이 모자라 이 단계까지 못 가는 날이 많다
    const results = await collectHubResults(hub, started + 100_000);
    const opinions = await collectHubOpinions(hub, started + 250_000);
    const entryCounts = await fillEntryCounts();
    return NextResponse.json({ results, opinions, entryCounts });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
