// 심사위원 목록·상세(관계 데이터)
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import JuriesApp from "@/components/JuriesApp";
import { authEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "심사위원 · 빌드톡" };

export default function JuriesPage() {
  return <JuriesApp authEnabled={authEnabled()} />;
}
