import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@mod-l10n/shared": path.resolve(import.meta.dirname, "packages/shared/src/index.ts"),
      "@mod-l10n/core": path.resolve(import.meta.dirname, "packages/core/src/index.ts"),
      "@mod-l10n/db": path.resolve(import.meta.dirname, "packages/db/src/index.ts"),
      "@mod-l10n/storage": path.resolve(import.meta.dirname, "packages/storage/src/index.ts"),
      "@mod-l10n/translator": path.resolve(import.meta.dirname, "packages/translator/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["packages/**/src/**/*.test.ts", "apps/**/src/**/*.test.ts"],
    globals: false,
  },
});
