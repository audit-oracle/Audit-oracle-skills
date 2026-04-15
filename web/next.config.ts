import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname),
  async rewrites() {
    return [
      {
        source: "/agent-api/:path*",
        destination: `${process.env.NEXT_PUBLIC_AGENT_API_URL ?? "http://localhost:7878"}/:path*`,
      },
    ];
  },
};

export default nextConfig;
