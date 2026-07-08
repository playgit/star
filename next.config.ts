import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image (traces the native
  // better-sqlite3 .node into .next/standalone/node_modules).
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
