import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: [
    "@mod-l10n/shared",
    "@mod-l10n/core",
    "@mod-l10n/db",
    "@mod-l10n/storage",
  ],
  serverExternalPackages: ["pg", "pg-boss", "pino"],
};

export default nextConfig;
