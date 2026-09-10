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
  experimental: {
    serverActions: {
      // The TLS gateway forwards `x-forwarded-host: kampoc.gsq.internal` while the browser's
      // Origin carries the `:3050` it was served on. Next compares the two to guard Server
      // Actions against CSRF and aborts on the mismatch ("Invalid Server Actions request"),
      // so the Latest-work infinite scroll failed in the container while working in dev,
      // where there is no proxy. Both spellings have to be allowed.
      allowedOrigins: ["kampoc.gsq.internal:3050", "kampoc.gsq.internal"],
    },
  },
};

export default nextConfig;
