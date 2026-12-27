import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: ["@twiggy/shared", "@twiggy/mcp"],
  outputFileTracingRoot: path.resolve(__dirname),
  outputFileTracingIncludes: {
    "/api/**/*": ["./data/*.json"],
    "/mcp": ["./data/*.json"],
  },
};

export default nextConfig;
