// 로그인: 사이트 비밀번호(SITE_PASSWORD) 또는 개발자 비밀번호(DEV_PASSWORD).
// 개발자 비밀번호로 들어오면 일반 로그인 쿠키에 더해 개발자 쿠키도 준다.
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, DEV_COOKIE, authEnabled, devEnabled, devToken, safeEqual, sessionToken } from "@/lib/auth";

const cookieOpts = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: AUTH_MAX_AGE,
};

export async function POST(request: NextRequest) {
  if (!authEnabled() && !devEnabled()) return NextResponse.json({ ok: true });
  const { password } = (await request.json().catch(() => ({}))) as { password?: string };
  const given = password ? await sessionToken(password) : "";
  const isSite = authEnabled() && Boolean(password) && safeEqual(given, await sessionToken(process.env.SITE_PASSWORD!));
  const isDev = devEnabled() && Boolean(password) && safeEqual(given, await sessionToken(process.env.DEV_PASSWORD!));
  if (!isSite && !isDev) {
    await new Promise((r) => setTimeout(r, 800)); // 연속 대입을 늦춘다
    return NextResponse.json({ error: { kind: "auth", message: "비밀번호가 맞지 않습니다." } }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true, dev: isDev });
  if (authEnabled()) res.cookies.set(AUTH_COOKIE, await sessionToken(process.env.SITE_PASSWORD!), cookieOpts);
  if (isDev) res.cookies.set(DEV_COOKIE, await devToken(), cookieOpts);
  else res.cookies.delete(DEV_COOKIE);
  return res;
}
