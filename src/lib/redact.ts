/**
 * Hostname, email and IP redaction — the rule Star's write paths apply so that no private
 * infrastructure name, personal domain or client domain reaches queryable data. Pure: no DB, no
 * network, no `scripts/` import. `scripts/lab/redact-check.ts` is its test, `scripts/redact.ts`
 * its report and guard. See .planning/hostname-redaction/PLAN.md §2 and docs/lab/10-redaction.md.
 *
 * The instrument is an explicit deny-list of **domain suffixes**, not a shape heuristic: the last
 * label of a dotted token is a near-perfect discriminator, and a shape rule would rewrite
 * `llama.cpp`, `window.confirm` and `gx10-meet.service` and corrupt technical prose. Anything in
 * none of the lists is left alone but *reported* as `unclassified`, which is what makes a
 * deny-list safe to live with.
 *
 * These tables live in code, not in `config/`: `config/` is excluded from the Docker image
 * (.dockerignore) and a security control must not be able to silently no-op because a file is
 * missing.
 */
import { createHash } from "crypto";
import { scanPeople, type CompiledPeople } from "./redact-people";

// --- the tables -------------------------------------------------------------------------------

/** What happens to the labels left of a matched private suffix. */
export type SubdomainMode =
  /** keep them as they are — they are Kam's own machine and product names */
  | "keep"
  /** keep only the leftmost label, dropping site codes (`dns-lb-1.akl.internal`) */
  | "first"
  /** replace them with a stable short digest, so distinct hosts stay distinct without naming them */
  | "hash";

export interface PrivateSuffix {
  /** The exact registrable domain (or internal suffix) matched at a label boundary. */
  suffix: string;
  /** The pseudonym it becomes. `.example` is RFC 2606 reserved, so a URL stays well-formed and can never resolve. */
  replacement: string;
  subdomains: SubdomainMode;
}

/**
 * Private suffixes → pseudonym FQDN. Distinct client letters are deliberate: several sessions are
 * *about* the difference between two domains ("swap the DNS alias to tm.expertsplus.ai" while
 * transmeet.kamstar.net stays live), and one shared placeholder would erase what the session is
 * about. Order here is documentation only — matching is longest-suffix-wins, computed below.
 */
export const PRIVATE_SUFFIXES: readonly PrivateSuffix[] = [
  { suffix: "lat.internal.ru.com", replacement: "internal.example", subdomains: "keep" },
  { suffix: "internal.ru.com", replacement: "internal.example", subdomains: "keep" },
  { suffix: "robo.ru.com", replacement: "client-c.example", subdomains: "hash" },
  // the parent of the two above: an ellipsised host ("wanda-gpu-2…ru.com" in a session table)
  // breaks the token and would otherwise leave `ru.com` behind
  { suffix: "ru.com", replacement: "internal.example", subdomains: "first" },
  { suffix: "gsq.internal", replacement: "internal.example", subdomains: "keep" },
  { suffix: "pluto.internal", replacement: "pluto.example", subdomains: "keep" },
  // the catch-all: any other *.internal. `host.docker.internal` and `company.internal` are exempt.
  { suffix: "internal", replacement: "internal.example", subdomains: "first" },
  { suffix: "tail07d1e.ts.net", replacement: "tailnet.example", subdomains: "keep" },
  { suffix: "kamstar.net", replacement: "personal.example", subdomains: "keep" },
  { suffix: "kamstar1.workers.dev", replacement: "personal.workers.example", subdomains: "keep" },
  { suffix: "pages.dev", replacement: "pages.example", subdomains: "keep" },
  { suffix: "expertsplus.ai", replacement: "client-a.example", subdomains: "keep" },
  { suffix: "corp-apps.com", replacement: "client-b.example", subdomains: "first" },
  { suffix: "corp-it.net", replacement: "client-d.example", subdomains: "keep" },
  { suffix: "techcorpapps.com", replacement: "client-e.example", subdomains: "keep" },
  { suffix: "devopstools.tech", replacement: "client-f.example", subdomains: "first" },
  // Kam's own orgs — kapa.group and qtz.ltd are also `gitAuthors` domains. Three distinct
  // pseudonyms on purpose: the sessions that mention them are about routing *between* them.
  { suffix: "kapa.group", replacement: "org-a.example", subdomains: "keep" },
  { suffix: "vinu.group", replacement: "org-b.example", subdomains: "keep" },
  { suffix: "tava.group", replacement: "org-c.example", subdomains: "keep" },
  { suffix: "qtz.ltd", replacement: "org-d.example", subdomains: "keep" },
  { suffix: "apipana.com", replacement: "client-g.example", subdomains: "keep" },
  { suffix: "tekn.group", replacement: "org-e.example", subdomains: "keep" },
  // classified 2026-11-11 from the sync's unclassified list: an org domain in a multi-org
  // deployment (its session pairs it with org-e), a non-delegated DNS zone, and a DNS provider's
  // NS domain. `first` keeps a label like `ns1` and drops the rest.
  { suffix: "tuki.group", replacement: "org-f.example", subdomains: "keep" },
  { suffix: "bit2host.com", replacement: "client-h.example", subdomains: "first" },
  { suffix: "cdnetdns.net", replacement: "client-i.example", subdomains: "first" },
  // a Cloudflare-owned domain whose *subdomain* is the secret: the tunnel UUID routing
  // evo.expertsplus.ai. `hash` is exactly the case this mode exists for.
  { suffix: "cfargotunnel.com", replacement: "tunnel.example", subdomains: "hash" },
  // nexusos is a project slug, not a domain owner
  { suffix: "nexusos.local", replacement: "nexusos.example", subdomains: "keep" },
  // Adjaicent's former brand (classified 2026-09-20)
  { suffix: "pageassist.xyz", replacement: "legacy-brand.example", subdomains: "keep" },
];

/**
 * Exact FQDNs with a name of their own, checked before the suffix walk. The alias fires only on
 * the whole token: `notkampoc.gsq.internal` falls through to the `gsq.internal` suffix rule.
 */
export const HOST_ALIASES: Readonly<Record<string, string>> = {
  "kampoc.gsq.internal": "devserver.internal.example",
};

/**
 * Public vendor domains: the brand is kept, the resolvable domain is dropped. Kept as a second
 * explicit deny-list rather than flipping the whole rule to an allow-list, so there are still
 * zero false positives and no exemption list to maintain for k8s API groups and library names.
 */
export const VENDOR_DOMAINS: Readonly<Record<string, string>> = {
  "github.com": "github.example",
  "gist.github.com": "gist.github.example",
  "docker.io": "dockerhub.example",
  "ghcr.io": "ghcr.example",
  "nvcr.io": "ngc.example",
  "nvidia.com": "nvidia.example",
  "huggingface.co": "huggingface.example",
  "anthropic.com": "anthropic.example",
  "api.anthropic.com": "api.anthropic.example",
  "claude.ai": "claude.example",
  "openai.com": "openai.example",
  "api.openai.com": "api.openai.example",
  "ollama.com": "ollama.example",
  "tailscale.com": "tailscale.example",
  "zoom.us": "zoom.example",
  "google.com": "google.example",
  "googleapis.com": "googleapis.example",
  "gstatic.com": "gstatic.example",
  "gmail.com": "gmail.example",
  "youtube.com": "youtube.example",
  "microsoft.com": "microsoft.example",
  "cloudflare.com": "cloudflare.example",
  "workers.dev": "workers.example",
  "pypi.org": "pypi.example",
  "golang.org": "golang.example",
  "modernc.org": "modernc.example",
  "matomo.org": "matomo.example",
  "vast.ai": "vast.example",
  "fireworks.ai": "fireworks.example",
  "requesty.ai": "requesty.example",
  "pyannote.ai": "pyannote.example",
  "krea.ai": "krea.example",
  "otter.ai": "otter.example",
  "openwebui.com": "openwebui.example",
  "boundaryless.io": "boundaryless.example",
  "pytorch.org": "pytorch.example",
  "npmjs.org": "npmjs.example",
  "npmjs.com": "npmjs.example",
  "sheetjs.com": "sheetjs.example",
  "quay.io": "quay.example",
  "draw.io": "draw.example",
  "diagrams.net": "diagrams.example",
};

/**
 * Dotted names that only look like hosts, and the fixture domains. Listed whether or not the last
 * label is a real TLD: it costs nothing and keeps the report's `unclassified` section clean
 * however `REPORT_TLDS` is tuned. Every entry here was read in its corpus context first —
 * including `BeatAction.link`, a `SceneRef` field on a `BeatAction` and the one dotted name in the
 * flagged set that turned out to be code rather than a domain.
 */
export const EXEMPT_DOMAINS: readonly string[] = [
  // RFC 2606 / RFC 6761 reserved — also what makes redaction idempotent, since every pseudonym
  // this module emits ends in `.example` and so classifies exempt on the next pass.
  "example",
  "invalid",
  "test",
  "localhost",
  // fixture / placeholder domains in docs and test data
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "acme-test.com",
  "beta-corp.com",
  "yourgroup.com",
  "company.com",
  "company.internal",
  "domain.local",
  "example.local",
  "test.local",
  // well-known special names that carry no information past the bare label
  "host.docker.internal",
  "svc.cluster.local",
  "gx10.local",
  // k8s API groups and library names
  "kubernetes.io",
  "app.kubernetes.io",
  "networking.k8s.io",
  "k8s.io",
  "cert-manager.io",
  "monitoring.coreos.com",
  "socket.io",
  // code: property accesses and method calls whose last label happens to be a TLD
  "harness.api.app",
  "chainlit.server.app",
  "services.app",
  "asyncio.run",
  "subprocess.run",
  "anyio.run",
  "rules.fixedcapacity.run",
  "deck.run",
  "system.run",
  "console.info",
  "db.info",
  "a.click",
  "input.click",
  "harness.store",
  "rt.store",
  "self.store",
  "p.live",
  "node.group",
  "window.location.host",
  "beataction.link",
  "chrome.storage.sync",
  "chrome.storage.local",
  "env.local",
  "env.production",
  "libgomp.so",
  "dockerfile.dev",
  "memory.oom.group",
];

/**
 * Email local parts that name a service rather than a person. These fall through to the host
 * rules instead of becoming `[email]`, which is what keeps `git@git.internal.ru.com` readable as
 * an ssh remote.
 */
export const GENERIC_LOCAL_PARTS: readonly string[] = [
  "git",
  "admin",
  "root",
  "user",
  "noreply",
  "no-reply",
  "bot",
  "test",
  "ci",
];

/** IPv4 literals that identify nobody: loopback, unspecified, broadcast, public resolvers. */
export const EXEMPT_IPS: readonly string[] = [
  "127.0.0.1",
  "0.0.0.0",
  "1.1.1.1",
  "1.0.0.1",
  "8.8.8.8",
  "8.8.4.4",
  "255.255.255.255",
];

/**
 * Report-only: which last labels make a dotted token worth listing as `unclassified`. It never
 * affects redaction — `redactText` matches explicit entries and nothing else. Without it the
 * report drowns in `install.sh`, `smoke.sh` and `deploy.sh`: `.sh` is a real TLD and shell script
 * names are the single largest source of domain-shaped tokens in this corpus.
 */
export const REPORT_TLDS: readonly string[] = [
  "com", "net", "org", "io", "ai", "co", "dev", "us", "uk", "de", "fr", "eu", "me", "tv", "gg",
  "pro", "biz", "info", "app", "run", "link", "click", "store", "live", "cloud", "page", "site",
  "online", "tech", "ltd", "group", "xyz", "internal", "local", "edu", "gov",
];

// --- classification ---------------------------------------------------------------------------

export type DomainClass = "private" | "vendor" | "exempt" | "unclassified";

interface Rule {
  cls: Exclude<DomainClass, "unclassified">;
  /** How a leak or an edit names the rule that caught it. */
  rule: string;
  private?: PrivateSuffix;
  vendor?: string;
}

/**
 * suffix → rule. Built once. A suffix can only appear in one list; where the tables ever overlap,
 * exempt beats private beats vendor, which is why they are inserted in that order.
 */
const RULES = new Map<string, Rule>();
for (const [domain, replacement] of Object.entries(VENDOR_DOMAINS)) {
  RULES.set(domain, { cls: "vendor", rule: `vendor:${domain}`, vendor: replacement });
}
for (const p of PRIVATE_SUFFIXES) {
  RULES.set(p.suffix, { cls: "private", rule: `private:${p.suffix}`, private: p });
}
for (const d of EXEMPT_DOMAINS) RULES.set(d, { cls: "exempt", rule: `exempt:${d}` });

/** A domain as the tables see it: lowercase, no trailing dot. */
const canon = (d: string) => d.toLowerCase().replace(/\.+$/, "");

/**
 * The longest matching table entry: the candidate itself, then the candidate with its leftmost
 * label stripped, and so on. Walking down from the whole string is what makes the match
 * longest-first, so `host.docker.internal` (exempt) beats the `internal` catch-all and
 * `kamstar1.workers.dev` (private) beats `workers.dev` (vendor).
 */
function matchRule(domain: string): { suffix: string; rule: Rule } | undefined {
  let d = canon(domain);
  for (;;) {
    const rule = RULES.get(d);
    if (rule) return { suffix: d, rule };
    const dot = d.indexOf(".");
    if (dot < 0) return undefined;
    d = d.slice(dot + 1);
  }
}

/** Which list a domain is in. Case-insensitive; a trailing dot is ignored. */
export function classifyDomain(d: string): DomainClass {
  if (HOST_ALIASES[canon(d)]) return "private";
  return matchRule(d)?.rule.cls ?? "unclassified";
}

/** What a matched host becomes. Returns undefined when the domain is exempt or unclassified. */
function replaceHost(domain: string): { text: string; rule: string; cls: DomainClass } | undefined {
  const d = canon(domain);
  const alias = HOST_ALIASES[d];
  if (alias) return { text: alias, rule: `alias:${d}`, cls: "private" };
  const hit = matchRule(d);
  if (!hit || hit.rule.cls === "exempt") return undefined;
  const prefix = d.length > hit.suffix.length ? d.slice(0, d.length - hit.suffix.length - 1) : "";
  if (hit.rule.vendor) {
    return { text: prefix ? `${prefix}.${hit.rule.vendor}` : hit.rule.vendor, rule: hit.rule.rule, cls: "vendor" };
  }
  const p = hit.rule.private!;
  let left = prefix;
  if (prefix) {
    if (p.subdomains === "first") left = prefix.split(".")[0];
    // hash the whole prefix, not just a label: that is what keeps two hosts under the same
    // suffix distinct without naming either of them.
    else if (p.subdomains === "hash") left = `h${createHash("sha256").update(prefix).digest("hex").slice(0, 4)}`;
  }
  return { text: left ? `${left}.${p.replacement}` : p.replacement, rule: hit.rule.rule, cls: "private" };
}

// --- the scanners -----------------------------------------------------------------------------

/**
 * A dotted host candidate. The left guard is what gives label boundaries: a match can never start
 * mid-label, so `notkampoc.gsq.internal` is one candidate with the prefix `notkampoc`, never a
 * `kampoc.gsq.internal` alias hit inside a longer label. The right guard rejects a following
 * `_`, which is not a hostname character: `settings.APP_VERSION` and `jobs.live_transcript_text`
 * are code, not `settings.app` and `jobs.live`. The left guard deliberately does **not** include
 * `.`, because a leading dot is real usage here — PLAN §2 quotes "Add `.techcorpapps.com`
 * alongside `.corp-it.net`", and `*.workers.dev` appears too. The last label must start with a
 * letter, which keeps version strings (`pkg@1.2.3`) out. Path, port and query need no handling:
 * they simply fall outside the match.
 */
const HOST_BODY = String.raw`(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]*(?![A-Za-z0-9_-])`;
const HOST_RE = new RegExp(String.raw`(?<![A-Za-z0-9_-])` + HOST_BODY, "g");

/** `local@domain`, the domain being a HOST_BODY. The left guard keeps npm scopes and decorators out. */
const EMAIL_RE = new RegExp(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@` + HOST_BODY, "g");

/**
 * A dotless ssh target (`ks@evo`, `admin@gx10`), reusing USER_AT_HOST_RE's negative lookaheads
 * from src/lib/kg/norm.ts: not an npm scope or decorator, not a package version.
 */
const SSH_TARGET_RE =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?!\d)(?!(?:latest|stable|next|beta|alpha|canary|rc)(?![A-Za-z0-9-]))[A-Za-z0-9-]+(?![A-Za-z0-9.-])/g;

/** An IPv4 literal. The left guard also rejects version strings, since `v` is a word character. */
const IPV4_RE = /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/g;

export interface RedactOptions {
  /**
   * Also redact dotless ssh targets (`ks@evo`). Off by default: the host has no domain to rewrite,
   * so the only available action is dropping the whole token. PLAN §2 leaves the call to Kam and
   * `npm run redact:report` shows what it would do.
   */
  sshTargets?: boolean;
  /**
   * Stage 4: the people rule, compiled from the gitignored list by `scripts/lib/redactor.ts`
   * (src/lib/redact-people.ts). Absent, the output is byte-identical to the three-stage rule —
   * which is what the container, `norm.ts` and `lab:redact` get.
   */
  people?: CompiledPeople;
}

type EditKind = "email" | "ssh" | "host" | "residual" | "ip" | "person";

interface Edit {
  start: number;
  end: number;
  /** The original text of the span. */
  value: string;
  /** What it becomes. */
  text: string;
  kind: EditKind;
  /** `private:<suffix>` | `alias:<fqdn>` | `vendor:<domain>` | `residual:<suffix>` | `email` | `ssh` | `ip` | `person:<id>` */
  rule: string;
  cls: DomainClass;
  /** A person edit's listed spellings: one, or several for a collapsed list ("two testers"). */
  members?: { start: number; value: string; id: string }[];
  /** A person edit's grammar: a role in prose, a slug in an identifier, or a collapsed list. */
  how?: "prose" | "ident" | "list";
}

const isGenericLocal = (local: string) => GENERIC_LOCAL_PARTS.includes(local.toLowerCase());

/**
 * Dotted private suffixes and the aliases, longest first. Deliberately private-only and
 * dotted-only: the bare `internal` catch-all would match the English word, and a vendor needle
 * would flag `notgithub.com`.
 */
const RESIDUAL_NEEDLES: readonly { needle: string; text: string }[] = [
  ...Object.entries(HOST_ALIASES).map(([needle, text]) => ({ needle, text })),
  ...PRIVATE_SUFFIXES.filter((p) => p.suffix.includes(".")).map((p) => ({ needle: p.suffix, text: p.replacement })),
].sort((a, b) => b.needle.length - a.needle.length);

/**
 * Defence in depth. `HOST_RE` matches a whole dotted token, so a private suffix buried in a token
 * whose *last* label is not a domain (`foo.kamstar.net.backup`) classifies as unclassified and no
 * host edit fires. That is a false negative, and a false negative here ships private data — so the
 * suffix is also looked for directly, at a label boundary, and swapped for its pseudonym wherever
 * no earlier pass covered it.
 *
 * Only the suffix is replaced: a residual is a shape the rule did not anticipate, so the labels
 * around it cannot be read as a hostname prefix and `subdomains` cannot be applied. That makes a
 * residual a signal the tables want extending, not a substitute for a proper entry.
 */
function scanResiduals(s: string, taken: readonly [number, number][]): Edit[] {
  const hay = s.toLowerCase();
  const out: Edit[] = [];
  for (const { needle, text } of RESIDUAL_NEEDLES) {
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
      const end = i + needle.length;
      const before = i > 0 ? hay[i - 1] : "";
      if (before && /[a-z0-9-]/.test(before)) continue; // mid-label: a different domain
      if (taken.some(([a, b]) => i < b && end > a)) continue;
      if (out.some((e) => i < e.end && end > e.start)) continue;
      out.push({ start: i, end, value: s.slice(i, end), text, kind: "residual", rule: `residual:${needle}`, cls: "private" });
    }
  }
  return out;
}

/**
 * Every change the rule would make to `s`, in offset order. `redactText` applies these and
 * `findLeaks` reports them, so the redactor and the guard can never disagree about what counts.
 *
 * The passes run **emails → hosts → IPs**, and that order is the whole reason
 * `git@git.internal.ru.com` stays a readable ssh remote while `kam@kamstar.net` becomes `[email]`:
 * a generic local part declines to consume the address, leaving its domain to the host pass.
 * With `opts.people`, a fourth pass (people) runs last, outside every span the first three took.
 */
function scan(s: string, opts: RedactOptions = {}): Edit[] {
  const edits: Edit[] = [];
  /** Spans an earlier pass has already claimed, so a later pass never edits inside one. */
  const taken: [number, number][] = [];
  const free = (start: number, end: number) => !taken.some(([a, b]) => start < b && end > a);

  // 1. emails
  for (const m of s.matchAll(EMAIL_RE)) {
    const at = m[0].indexOf("@");
    const local = m[0].slice(0, at);
    const domain = m[0].slice(at + 1);
    const start = m.index!;
    const end = start + m[0].length;
    if (classifyDomain(domain) === "exempt") {
      taken.push([start, end]); // a fixture address stays whole
      continue;
    }
    if (isGenericLocal(local)) continue; // the host pass rewrites the domain in place
    edits.push({ start, end, value: m[0], text: "[email]", kind: "email", rule: "email", cls: "private" });
    taken.push([start, end]);
  }

  // 1b. dotless ssh targets, off by default
  if (opts.sshTargets) {
    for (const m of s.matchAll(SSH_TARGET_RE)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (!free(start, end)) continue;
      if (isGenericLocal(m[0].slice(0, m[0].indexOf("@")))) continue;
      edits.push({ start, end, value: m[0], text: "[email]", kind: "ssh", rule: "ssh", cls: "private" });
      taken.push([start, end]);
    }
  }

  // 2. hosts
  for (const m of s.matchAll(HOST_RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (!free(start, end)) continue;
    const hit = replaceHost(m[0]);
    if (!hit) continue;
    edits.push({ start, end, value: m[0], text: hit.text, kind: "host", rule: hit.rule, cls: hit.cls });
    taken.push([start, end]);
  }

  // 2b. residuals: defence in depth, see RESIDUAL_NEEDLES
  for (const e of scanResiduals(s, taken)) {
    edits.push(e);
    taken.push([e.start, e.end]);
  }

  // 3. IPs
  for (const m of s.matchAll(IPV4_RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (!free(start, end)) continue;
    if (EXEMPT_IPS.includes(m[0])) continue;
    // a leading-zero octet is not how an address is written: `13.3.1.008` is a serial number
    if (m[0].split(".").some((o) => Number(o) > 255 || (o.length > 1 && o.startsWith("0")))) continue;
    edits.push({ start, end, value: m[0], text: "[ip]", kind: "ip", rule: "ip", cls: "private" });
    taken.push([start, end]);
  }

  // 4. people — last, so `name@domain` has already become `[email]`
  if (opts.people) {
    for (const e of scanPeople(s, opts.people, taken)) {
      const members = e.members.map((m) => ({ start: m.start, value: m.value, id: m.id }));
      const rule = `person:${[...new Set(members.map((m) => m.id))].join("+")}`;
      edits.push({ start: e.start, end: e.end, value: s.slice(e.start, e.end), text: e.text, kind: "person", rule, cls: "private", members, how: e.how });
    }
  }

  return edits.sort((a, b) => a.start - b.start);
}

/**
 * The rule. Emails → hosts → IPs, case-insensitive, label-boundary aware, path/port/query left
 * attached. Safe inside backticks, inside URLs and inside the JSON string that is
 * `sessions.changes`: every replacement uses only `[a-z0-9.-]`, `[email]` or `[ip]`, so a JSON
 * column stays parseable.
 *
 * Idempotent by construction: `[email]` and `[ip]` hold no dot or `@`, and every pseudonym ends in
 * the reserved `.example`, which `EXEMPT_DOMAINS` classifies exempt.
 *
 * With `opts.people`, stage 4 replaces listed names and handles with roles and slugs (letters,
 * spaces, hyphens and the source's apostrophe — still JSON-safe). `compilePeople` refuses a role
 * or slug that contains a listed spelling, which keeps the four stages idempotent together.
 */
export function redactText(s: string, opts?: RedactOptions): string {
  if (!s) return s;
  const edits = scan(s, opts);
  if (!edits.length) return s;
  let out = "";
  let at = 0;
  for (const e of edits) {
    out += s.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + s.slice(at);
}

export interface Leak {
  /** The offending text, exactly as it appears. */
  value: string;
  /** Its offset in the string it was found in. */
  offset: number;
  /** The rule that should have caught it: `private:<suffix>` | `alias:<fqdn>` | `vendor:<domain>` | `residual:<suffix>` | `email` | `ssh` | `ip`. */
  rule: string;
  /** `private` for an alias, a private suffix, an email or an IP; `vendor` for a vendor domain. */
  cls: DomainClass;
  /** What the rule would have made of it. */
  redacted: string;
}

/**
 * Every deny-listed suffix, non-exempt email and non-exempt IP still present in `s`. The guard
 * (`npm run redact:check`) is this over every text column of the DB, and the invariant the
 * roadmap rests on is `findLeaks(redactText(s)).length === 0`.
 */
export function findLeaks(s: string, opts?: RedactOptions): Leak[] {
  if (!s) return [];
  return scan(s, opts).flatMap((e) =>
    // a person edit reports each listed spelling it covers, so "A and B" is two leaks, one per person
    e.members
      ? e.members.map((m) => ({ value: m.value, offset: m.start, rule: `person:${m.id}`, cls: e.cls, redacted: e.text }))
      : [{ value: e.value, offset: e.start, rule: e.rule, cls: e.cls, redacted: e.text }]
  );
}

export interface RedactSpan {
  start: number;
  end: number;
  /** The original text of the span. */
  value: string;
  /** What `redactText` puts there. */
  text: string;
  rule: string;
  /** Set on a person edit (stage 4). */
  members?: { start: number; value: string; id: string }[];
  how?: "prose" | "ident" | "list";
}

/**
 * The edits `redactText` applies, with their offsets in `s`. For a report that wants to show the
 * after-text of one window of a long string: a person's grammar depends on the whole text (a first
 * mention is "a tester", a later one "the tester"), so re-redacting an excerpt would misquote it.
 */
export function redactSpans(s: string, opts?: RedactOptions): RedactSpan[] {
  if (!s) return [];
  return scan(s, opts).map((e) => ({ start: e.start, end: e.end, value: e.value, text: e.text, rule: e.rule, members: e.members, how: e.how }));
}

export interface DomainHit {
  value: string;
  offset: number;
  cls: DomainClass;
  /** The table entry that matched, when one did. */
  entry?: string;
}

/**
 * Every dotted host candidate in `s` with its classification — including the `unclassified` ones
 * `redactText` deliberately leaves alone. This is what `npm run redact:report` triages from: a
 * future client domain surfaces here instead of slipping through silently.
 */
export function findDomains(s: string): DomainHit[] {
  if (!s) return [];
  const out: DomainHit[] = [];
  for (const m of s.matchAll(HOST_RE)) {
    const d = canon(m[0]);
    if (HOST_ALIASES[d]) {
      out.push({ value: m[0], offset: m.index!, cls: "private", entry: d });
      continue;
    }
    const hit = matchRule(d);
    out.push({ value: m[0], offset: m.index!, cls: hit?.rule.cls ?? "unclassified", entry: hit?.suffix });
  }
  return out;
}

/** Is this candidate's last label one the report is willing to call a domain? See REPORT_TLDS. */
export function isReportableDomain(d: string): boolean {
  return REPORT_TLDS.includes(canon(d).split(".").pop() ?? "");
}
