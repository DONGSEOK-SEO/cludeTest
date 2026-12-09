import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 세움터 공고서(pdf) 읽기: pdf.js는 묶지 않고 node_modules에서 그대로 쓴다. 한글 글꼴 표(CMap)는 파일로 읽으므로 수집 함수에 같이 싣는다
  serverExternalPackages: ["unpdf", "pdfjs-dist"],
  outputFileTracingIncludes: {
    "/api/cron/competitions-daily": ["./node_modules/pdfjs-dist/cmaps/**", "./node_modules/pdfjs-dist/standard_fonts/**"],
    "/api/admin/competitions/collect": ["./node_modules/pdfjs-dist/cmaps/**", "./node_modules/pdfjs-dist/standard_fonts/**"],
  },
};

export default nextConfig;
