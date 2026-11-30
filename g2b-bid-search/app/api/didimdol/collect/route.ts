// 디딤돌 [수집] 버튼 (개발자 비밀번호로 로그인한 사람만). GET: 상태, POST: 수집 요청
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { DEV_COOKIE, isDevToken } from "@/lib/auth";
import { createRequest, getRequestState } from "@/lib/server/didimdol/request";

async function denied() {
  const jar = await cookies();
  if (await isDevToken(jar.get(DEV_COOKIE)?.value)) return null;
  return NextResponse.json({ error: { kind: "auth", message: "개발자 비밀번호로 로그인해야 합니다." } }, { status: 403 });
}

export async function GET() {
  return (await denied()) ?? NextResponse.json(await getRequestState());
}

export async function POST() {
  return (await denied()) ?? NextResponse.json(await createRequest());
}
