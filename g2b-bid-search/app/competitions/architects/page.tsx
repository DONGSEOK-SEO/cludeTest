// 건축 설계공모 > 건축가(건축사사무소) 목록
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import ArchitectsApp from "@/components/ArchitectsApp";
import { authEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "건축가 · 빌드톡" };

export default function ArchitectsPage() {
  return <ArchitectsApp authEnabled={authEnabled()} />;
}
