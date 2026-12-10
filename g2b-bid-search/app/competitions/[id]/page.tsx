// 건축 설계공모 > 공모 상세(일정·개요·심사위원·발주처 · 심사위원 분석 · 공모 분석)
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import CompetitionApp from "@/components/CompetitionApp";
import { authEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "설계공모 상세 · 빌드톡" };

export default async function CompetitionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompetitionApp key={id} authEnabled={authEnabled()} id={decodeURIComponent(id)} />;
}
