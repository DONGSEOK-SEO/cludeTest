// 건축HUB 심사결과서류 원문 PDF 열기: /api/competitions/hub-file?id=123&kind=opinion
// 건축HUB는 파일을 POST로만 내줘서 링크를 바로 걸 수 없다. 서버가 받아 그대로 넘긴다(저장하지 않음)
import { NextResponse, type NextRequest } from "next/server";
import { q } from "@/lib/server/db";
import { HubClient, type HubResultFile } from "@/lib/server/competitions/hub";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const kind = request.nextUrl.searchParams.get("kind") ?? "";
  if (!/^\d{1,18}$/.test(id) || !/^[a-z]{3,10}$/.test(kind)) return NextResponse.json({ error: { kind: "input", message: "잘못된 요청입니다." } }, { status: 400 });
  try {
    const [row] = await q<{ files: HubResultFile[] | null }>(`SELECT hub_result->'files' AS files FROM competitions WHERE id = $1 AND source = 'hub'`, [id]);
    const f = row?.files?.find((x) => x.kind === kind);
    if (!f) return NextResponse.json({ error: { kind: "input", message: "해당 서류가 없습니다." } }, { status: 404 });
    const hub = new HubClient();
    await hub.open();
    const buf = await hub.resultFile(f.file);
    const name = /\.pdf$/i.test(f.name) ? f.name : `${f.name}.pdf`;
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    console.error("건축HUB 서류 열기 실패:", (e as Error).message);
    return NextResponse.json({ error: { kind: "api", message: "건축HUB에서 서류를 받지 못했습니다." } }, { status: 502 });
  }
}
