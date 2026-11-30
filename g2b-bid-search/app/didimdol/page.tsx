// 디딤돌 R&D 선정기업 화면
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import DidimdolApp from "@/components/DidimdolApp";
import { authEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "디딤돌 R&D 선정기업 · 빌드톡" };

export default function DidimdolPage() {
  return <DidimdolApp authEnabled={authEnabled()} />;
}
