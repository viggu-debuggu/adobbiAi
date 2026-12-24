import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@twiggy/shared": path.resolve(__dirname, "./packages/shared/src/index.ts"),
      "@twiggy/mcp": path.resolve(__dirname, "./packages/mcp/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    fileParallelism: false,
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ||
        "postgresql://postgres:postgres_twiggy@localhost:5434/twiggy_genie_test?schema=public",
      JWT_SECRET: "test-twiggy-genie-jwt-secret-key-32-chars",
    },
  },
});
