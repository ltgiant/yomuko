import path from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// 모노레포 루트의 .env를 웹·워커·dbmate가 함께 쓴다.
// 먼저 읽은 값이 이기므로 우선순위는 셸 환경 변수 > 루트 .env > apps/web/.env* 순이다.
loadEnvConfig(path.resolve(process.cwd(), "../.."), process.env.NODE_ENV !== "production");

const nextConfig: NextConfig = {
  transpilePackages: ["@yomuko/contracts"],
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
