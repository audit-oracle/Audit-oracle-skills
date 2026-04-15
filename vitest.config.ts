import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    environment: "node",
    include: ["agent/**/*.test.ts", "scripts/**/*.test.ts"],
    testTimeout: 15_000,
  },
});
