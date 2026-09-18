/**
 * tsx doesn't load .env.local (only `next dev` does), so a script that needs a secret, such as
 * COPILOT_API_KEY for Wanda, calls this first. Real environment variables win over the file,
 * because process.loadEnvFile never overwrites a key that is already set.
 *
 * Scripts only: src/ must never import this. The container has no .env.local; compose
 * supplies its env.
 */
import fs from "fs";

export function loadLocalEnv(file = ".env.local"): void {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
