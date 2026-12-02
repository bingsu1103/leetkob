import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "backend",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "frontend",
          include: ["frontend/test/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: ["frontend/test/setup.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      thresholds: {
        lines: 90,
        functions: 90,
        statements: 90,
        branches: 85,
      },
    },
  },
});
