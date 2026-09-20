const EXT_TECH: Record<string, string> = {
  ts: "TypeScript",
  tsx: "React",
  jsx: "React",
  js: "JavaScript",
  mjs: "JavaScript",
  py: "Python",
  go: "Go",
  rs: "Rust",
  rb: "Ruby",
  vue: "Vue",
  svelte: "Svelte",
  swift: "Swift",
  kt: "Kotlin",
  java: "Java",
  cs: "C#",
  sql: "SQL",
  sh: "Shell",
  zsh: "Shell",
  css: "CSS",
  scss: "CSS",
  html: "HTML",
  tf: "Terraform",
  proto: "gRPC",
};

// keyword (case-insensitive, word-boundary) -> canonical tech label
const KEYWORD_TECH: [RegExp, string][] = [
  [/\bnext\.?js\b/i, "Next.js"],
  [/\breact\b/i, "React"],
  [/\btypescript\b/i, "TypeScript"],
  [/\btailwind(css)?\b/i, "Tailwind"],
  [/\bvite\b/i, "Vite"],
  [/\belectron\b/i, "Electron"],
  [/\bexpress\b/i, "Express"],
  [/\bfastify\b/i, "Fastify"],
  [/\bfastapi\b/i, "FastAPI"],
  [/\bflask\b/i, "Flask"],
  [/\bdjango\b/i, "Django"],
  [/\bpython\b/i, "Python"],
  [/\bnode(\.js)?\b/i, "Node.js"],
  [/\bdocker(-compose|file)?\b/i, "Docker"],
  [/\bkubernetes\b|\bk8s\b|\bhelm\b|\bargo ?cd\b/i, "Kubernetes"],
  [/\bk3s\b/i, "k3s"],
  [/\bpostgres(ql)?\b/i, "PostgreSQL"],
  [/\bsqlite\b/i, "SQLite"],
  [/\bredis\b/i, "Redis"],
  [/\bmongodb?\b/i, "MongoDB"],
  [/\bliquibase\b/i, "Liquibase"],
  [/\bprisma\b/i, "Prisma"],
  [/\bminio\b|\bs3\b/i, "S3/MinIO"],
  [/\bwebsocket/i, "WebSockets"],
  [/\bgraphql\b/i, "GraphQL"],
  [/\bwhisper\b/i, "Whisper"],
  [/\bparakeet\b/i, "Parakeet ASR"],
  [/\bdiariz/i, "Diarization"],
  [/\basr\b|\bspeech.to.text\b|\btranscri(be|ption)\b/i, "Speech-to-Text"],
  // Named model vendors/runtimes (Claude/Anthropic, OpenAI, Ollama, LM Studio) are
  // deliberately NOT tech labels — they are models, not stack choices. Keep the
  // capability labels below instead.
  [/\bmcp\b/i, "MCP"],
  [/\brag\b|\bretrieval.augmented\b/i, "RAG"],
  [/\bembeddings?\b|\bvector (db|store|search)\b/i, "Embeddings"],
  [/\bllm\b|\blarge language model\b/i, "LLM"],
  // Serving infrastructure, not models, so the vendor exclusion above does not apply. Neither is
  // caught by the LLM row either: the letter before "llm" removes the word boundary.
  [/\bvllm\b/i, "vLLM"],
  [/\blitellm\b/i, "LiteLLM"],
  [/\bpaddleocr\b|\bocr\b/i, "OCR"],
  [/\bchrome extension\b|\bmanifest\.json\b|\bbrowser extension\b/i, "Browser Extension"],
  [/\bobsidian\b/i, "Obsidian Plugin"],
  [/\bmatomo\b/i, "Matomo"],
  [/\bconfluence\b/i, "Confluence"],
  [/\bldap s?\b|\bldaps\b/i, "LDAP"],
  [/\boauth2?\b|\boidc\b|\bkeycloak\b|\bidp\b/i, "Identity/SSO"],
  [/\bgitlab ci\b|\b\.gitlab-ci\b/i, "GitLab CI"],
  [/\bgithub actions\b/i, "GitHub Actions"],
  [/\bnginx\b|\btraefik\b|\bcaddy\b/i, "Reverse Proxy"],
  [/\btls\b|\bhttps certificat/i, "TLS"],
  [/\bcloudflare\b/i, "Cloudflare"],
  [/\bshadcn\b|\bradix\b/i, "shadcn/Radix"],
  [/\bzustand\b|\bredux\b|\btanstack\b|\breact query\b/i, "State Mgmt"],
  [/\bjest\b|\bvitest\b|\bplaywright\b|\bpytest\b|\bsupertest\b/i, "Testing"],
  [/\bpwa\b|\bservice worker\b/i, "PWA"],
  [/\bwebrtc\b/i, "WebRTC"],
  [/\bffmpeg\b/i, "FFmpeg"],
  [/\bpdf\b/i, "PDF Processing"],
  [/\bgrafana\b|\bprometheus\b|\bobservability\b/i, "Observability"],
  [/\bcuda\b|\bgpu\b/i, "GPU"],
  [/\bhuggingface\b|\btransformers\b|\bpytorch\b|\btorch\b/i, "ML/PyTorch"],
];

/**
 * Every label this module can emit (file extensions, keywords, manifests), sorted. The knowledge
 * graph's Technology vocabulary, and the list the graph extractor hands the LLM.
 */
export const TECH_LABELS: readonly string[] = [
  ...new Set([...Object.values(EXT_TECH), ...KEYWORD_TECH.map(([, label]) => label)]),
].sort();

export { KEYWORD_TECH };

/** Extract normalized tech labels from free text + changed file paths. */
export function extractTech(text: string, changePaths: string[] = []): string[] {
  const found = new Set<string>();
  for (const p of changePaths) {
    const ext = p.split(".").pop()?.toLowerCase();
    if (ext && EXT_TECH[ext]) found.add(EXT_TECH[ext]);
  }
  for (const [re, label] of KEYWORD_TECH) {
    if (re.test(text)) found.add(label);
  }
  return [...found].sort();
}

/** Headline tech from a project's manifest files (package.json deps etc.). */
export function techFromManifest(opts: {
  packageJson?: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } | null;
  hasPyproject?: boolean;
  hasRequirementsTxt?: boolean;
  hasGoMod?: boolean;
  hasDockerfile?: boolean;
  hasDockerCompose?: boolean;
}): string[] {
  const t = new Set<string>();
  const deps = {
    ...(opts.packageJson?.dependencies ?? {}),
    ...(opts.packageJson?.devDependencies ?? {}),
  };
  const has = (name: string) => Object.keys(deps).some((d) => d === name || d.startsWith(name + "/") || d.includes(name));
  if (opts.packageJson) t.add("Node.js");
  if (has("typescript")) t.add("TypeScript");
  if (has("react")) t.add("React");
  if (has("next")) t.add("Next.js");
  if (has("vue")) t.add("Vue");
  if (has("electron")) t.add("Electron");
  if (has("express")) t.add("Express");
  if (has("fastify")) t.add("Fastify");
  if (has("vite")) t.add("Vite");
  if (has("tailwindcss")) t.add("Tailwind");
  if (opts.hasPyproject || opts.hasRequirementsTxt) t.add("Python");
  if (opts.hasGoMod) t.add("Go");
  if (opts.hasDockerfile || opts.hasDockerCompose) t.add("Docker");
  return [...t].sort();
}
