import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image (traces the native
  // better-sqlite3 .node into .next/standalone/node_modules).
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
  // The copilot's help corpus is read from disk at runtime; standalone tracing
  // won't discover the glob, so include it explicitly or it's missing in the image.
  outputFileTracingIncludes: {
    "/api/copilot/chat": ["./help_content/**"],
  },
};

export default nextConfig;
