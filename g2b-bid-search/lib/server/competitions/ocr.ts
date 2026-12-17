// 스캔 PDF 글자 인식(2026-12-17, 대표가 Google Cloud Vision API 키 발급). 환경 변수 GOOGLE_VISION_KEY 가 없으면 쓰지 않는다.
// - files:annotate(DOCUMENT_TEXT_DETECTION)는 한 번에 5쪽까지라 5쪽씩 나눠 부른다
// - 달마다 쓴 쪽수를 ocr_usage 에 적고 OCR_MONTHLY_PAGES(기본 3,000)를 넘으면 멈춘다. 무료는 월 1,000쪽, 넘는 분은 1,000쪽당 1.5달러(대표 승인 2026-12-17: 밀린 것을 빨리 읽으려고 900→3,000)
import "server-only";
import { q } from "../db";

const LIMIT = Number(process.env.OCR_MONTHLY_PAGES) > 0 ? Number(process.env.OCR_MONTHLY_PAGES) : 3000;

export const hasVision = () => Boolean(process.env.GOOGLE_VISION_KEY);

const month = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7); // KST 기준 달

async function ensureUsage() {
  await q(`CREATE TABLE IF NOT EXISTS ocr_usage (month TEXT PRIMARY KEY, pages INT NOT NULL DEFAULT 0)`);
}

/** 이번 달 남은 쪽수 */
export async function ocrPagesLeft() {
  await ensureUsage();
  const [r] = await q<{ pages: number }>(`SELECT pages FROM ocr_usage WHERE month = $1`, [month()]);
  return Math.max(0, LIMIT - (r?.pages ?? 0));
}

async function addUsage(pages: number) {
  await q(`INSERT INTO ocr_usage (month, pages) VALUES ($1, $2) ON CONFLICT (month) DO UPDATE SET pages = ocr_usage.pages + $2`, [month(), pages]);
}

export async function pdfPageCount(buf: Buffer) {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  return pdf.numPages;
}

export class OcrBudgetError extends Error {}
/** Vision 자체가 막힘(결제 계정 없음·키 잘못됨·API 꺼짐 등). 공모 탓이 아니므로 표시하지 않고 이번 실행을 멈춘다 */
export class OcrServiceError extends Error {}

/**
 * PDF 앞쪽 maxPages 쪽을 글자로 읽는다. 이번 달 남은 쪽수가 모자라면 OcrBudgetError.
 * 쪽마다 글자를 이어 붙여 돌려준다(쪽 사이는 빈 줄).
 */
export async function ocrPdf(buf: Buffer, maxPages: number): Promise<{ text: string; pages: number }> {
  const key = process.env.GOOGLE_VISION_KEY;
  if (!key) throw new Error("GOOGLE_VISION_KEY 없음");
  const pages = Math.min(await pdfPageCount(buf), maxPages);
  if (pages <= 0) return { text: "", pages: 0 };
  if ((await ocrPagesLeft()) < pages) throw new OcrBudgetError("이번 달 OCR 쪽수를 다 씀");
  const content = buf.toString("base64");
  const out: string[] = [];
  for (let from = 1; from <= pages; from += 5) {
    const want = Array.from({ length: Math.min(5, pages - from + 1) }, (_, i) => from + i);
    const res = await fetch(`https://vision.googleapis.com/v1/files:annotate?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: [
          {
            inputConfig: { content, mimeType: "application/pdf" },
            features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
            imageContext: { languageHints: ["ko"] },
            pages: want,
          },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      responses?: { error?: { message?: string }; responses?: { fullTextAnnotation?: { text?: string }; error?: { message?: string } }[] }[];
    };
    // 요청이 처리됐으면(일부 쪽 오류 포함) 쪽수만큼 과금되므로 먼저 적는다
    if (res.ok) await addUsage(want.length);
    const err = body.error?.message ?? body.responses?.[0]?.error?.message;
    if (!res.ok) throw new OcrServiceError(`Vision ${res.status}: ${(err ?? "").slice(0, 200)}`);
    if (err) throw new Error(`Vision: ${err.slice(0, 160)}`);
    for (const p of body.responses?.[0]?.responses ?? []) out.push(p.fullTextAnnotation?.text ?? "");
  }
  return { text: out.join("\n\n").trim(), pages };
}
