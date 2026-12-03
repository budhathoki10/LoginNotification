import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 90 },
      include: ["src/**/*.ts"],
      reporter: ["text", "json-summary", "html"],
    },
  },
});
