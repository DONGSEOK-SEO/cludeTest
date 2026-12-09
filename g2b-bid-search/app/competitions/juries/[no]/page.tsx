// 건축 설계공모 > 심사위원 상세(개요·관계 분석·위촉된 공모)
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import JurorApp from "@/components/JurorApp";
import { authEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "심사위원 상세 · 빌드톡" };

export default async function JurorPage({ params }: { params: Promise<{ no: string }> }) {
  const { no } = await params;
  return <JurorApp authEnabled={authEnabled()} judgeNo={decodeURIComponent(no)} />;
}
