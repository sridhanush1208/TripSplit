import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: process.env.E2E ? ["e2e/**/*.e2e.test.ts"] : ["src/**/*.test.ts"],
    testTimeout: 30000,
    sequence: { concurrent: false },
  },
});
