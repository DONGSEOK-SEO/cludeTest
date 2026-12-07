// 건축 설계공모 화면
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import CompetitionsApp from "@/components/CompetitionsApp";
import { authEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "건축 설계공모 · 빌드톡" };

export default function CompetitionsPage() {
  return <CompetitionsApp authEnabled={authEnabled()} />;
}
