// 디딤돌 R&D 선정기업 화면
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { cookies } from "next/headers";
import DidimdolApp from "@/components/DidimdolApp";
import { DEV_COOKIE, authEnabled, isDevToken } from "@/lib/auth";

export const metadata: Metadata = { title: "디딤돌 R&D 선정기업 · 빌드톡" };

export default async function DidimdolPage() {
  const isDev = await isDevToken((await cookies()).get(DEV_COOKIE)?.value);
  return <DidimdolApp authEnabled={authEnabled() || isDev} isDev={isDev} />;
}
