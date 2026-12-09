// 건축 설계공모 > 건축가 상세(개요·관계 분석·입상 공모 분석·입상한 공모전)
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import ArchitectApp from "@/components/ArchitectApp";
import { authEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "건축가 상세 · 빌드톡" };

export default async function ArchitectPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return <ArchitectApp authEnabled={authEnabled()} akey={decodeURIComponent(key)} />;
}
