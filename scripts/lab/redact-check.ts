/**
 * The unit test for src/lib/redact.ts (`npm run lab:redact`): what the rule rewrites, what it
 * must leave alone, which list each domain is in, and the properties the guard depends on
 * (idempotence, and `findLeaks(redactText(s)) === []`). Pure, offline, no DB. Add a case when a
 * domain surprises you — the idempotence sweep at the end picks it up automatically.
 *
 * Usage: npm run lab:redact [-- "some.host or a whole sentence"]   (prints its class and redaction)
 */
import {
  classifyDomain,
  findDomains,
  findLeaks,
  redactText,
  type DomainClass,
  type RedactOptions,
} from "../../src/lib/redact";

type Case = { label: string; ok: boolean; detail: string };
const cases: Case[] = [];
/** Every input the file feeds the rule, re-checked for idempotence at the end. */
const corpus: string[] = [];

/** `s` becomes exactly `want`. */
function red(s: string, want: string, opts?: RedactOptions) {
  corpus.push(s);
  const got = redactText(s, opts);
  cases.push({ label: `${JSON.stringify(s)} → ${JSON.stringify(want)}`, ok: got === want, detail: got });
}

/** `s` is left exactly as it is. */
function keep(s: string, opts?: RedactOptions) {
  corpus.push(s);
  const got = redactText(s, opts);
  cases.push({ label: `untouched: ${JSON.stringify(s)}`, ok: got === s, detail: got });
}

/** `d` is in the expected list. */
function cls(d: string, want: DomainClass) {
  corpus.push(d);
  const got = classifyDomain(d);
  cases.push({ label: `classifyDomain(${JSON.stringify(d)}) = ${want}`, ok: got === want, detail: got });
}

function check(label: string, ok: boolean, detail: string) {
  cases.push({ label, ok, detail });
}

// --- private suffixes, each with its subdomain mode ---------------------------------------------
red("wanda-gpu-2.lat.internal.ru.com", "wanda-gpu-2.internal.example");
red("wanda-gpu-2-a.lat.internal.ru.com", "wanda-gpu-2-a.internal.example");
check(
  "hash mode aside, the two wanda hosts stay distinct",
  redactText("wanda-gpu-2.lat.internal.ru.com") !== redactText("wanda-gpu-2-a.lat.internal.ru.com"),
  `${redactText("wanda-gpu-2.lat.internal.ru.com")} | ${redactText("wanda-gpu-2-a.lat.internal.ru.com")}`
);
red("git.internal.ru.com", "git.internal.example");
red("lat.internal.ru.com", "internal.example"); // the bare suffix: no prefix to keep
red("mattermost.lat.internal.ru.com", "mattermost.internal.example");
// gsq.internal: the exact alias, and the label-boundary negative that must NOT take it
red("kampoc.gsq.internal", "devserver.internal.example");
red("notkampoc.gsq.internal", "notkampoc.internal.example");
red("gsq.internal", "internal.example");
red("rise.pluto.internal", "rise.pluto.example");
// the .internal catch-all is `first`: the site code is deliberately dropped
red("dns-loadbalancer-1.akl.internal", "dns-loadbalancer-1.internal.example");
red("dns-lb-1.gsm.internal", "dns-lb-1.internal.example");
red("evo.tail07d1e.ts.net", "evo.tailnet.example");
red("transmeet.kamstar.net", "transmeet.personal.example");
red("ma-crm.kamstar1.workers.dev", "ma-crm.personal.workers.example"); // beats the vendor workers.dev
red("rise-mini.pages.dev", "rise-mini.pages.example");
red("tm.expertsplus.ai", "tm.client-a.example");
red("docker-push.latitc.corp-apps.com", "docker-push.client-b.example"); // `first` drops latitc
red("join.corp-it.net", "join.client-d.example");
red("techcorpapps.com", "client-e.example");
red("ma-crm.latitc.devopstools.tech", "ma-crm.client-f.example");
red("qtz.ltd", "org-d.example");
red("apipana.com", "client-g.example");
red("nexusos.local", "nexusos.example");
red("pageassist.xyz", "legacy-brand.example"); // Adjaicent's former brand, classified 2026-09-20

// robo.ru.com is `hash`: an asset tag must not survive, but two hosts must stay two hosts
const roboA = redactText("gbqudw-00002.gbqu.robo.ru.com");
const roboB = redactText("vm-82229-a.eslu.robo.ru.com");
corpus.push("gbqudw-00002.gbqu.robo.ru.com", "vm-82229-a.eslu.robo.ru.com");
check("robo.ru.com hashes the prefix", /^h[0-9a-f]{4}\.client-c\.example$/.test(roboA), roboA);
check("robo.ru.com keeps two hosts distinct", roboA !== roboB, `${roboA} | ${roboB}`);
check("robo.ru.com hashing is stable", redactText("gbqudw-00002.gbqu.robo.ru.com") === roboA, roboA);

// the three routing domains: the sessions are *about* routing between them, so one shared
// placeholder would erase what the session says
const groups = ["kapa.group", "vinu.group", "tava.group"].map((d) => redactText(d));
check("kapa/vinu/tava map to three distinct pseudonyms", new Set(groups).size === 3, groups.join(" | "));
red("kapa.group → primary, vinu.group → vinu, else → external", "org-a.example → primary, org-b.example → vinu, else → external");
keep("group_name span only when node.group unresolved"); // the rules are exact domains, never the .group TLD

// a leading dot is real usage, and PLAN §2 quotes this sentence
red("Add `.techcorpapps.com` alongside `.corp-it.net`", "Add `.client-e.example` alongside `.client-d.example`");
red("Deployed to `*.workers.dev`, custom domain deferred", "Deployed to `*.workers.example`, custom domain deferred");

// --- path, port, query, backticks, markdown, JSON ----------------------------------------------
red("tm.expertsplus.ai/v1", "tm.client-a.example/v1");
red("kampoc.gsq.internal:3010", "devserver.internal.example:3010");
red("https://kampoc.gsq.internal:3050/atlas?q=wanda", "https://devserver.internal.example:3050/atlas?q=wanda");
red("the `tm.expertsplus.ai` alias", "the `tm.client-a.example` alias");
red("[Wanda](http://wanda-gpu-2.lat.internal.ru.com:8000/v1)", "[Wanda](http://wanda-gpu-2.internal.example:8000/v1)");
const changesJson = JSON.stringify([{ path: "scripts/deploy.sh", description: "push to kampoc.gsq.internal:3050" }]);
const changesOut = redactText(changesJson);
corpus.push(changesJson);
let parsed: { path: string; description: string }[] | null = null;
try {
  parsed = JSON.parse(changesOut);
} catch {
  /* reported below */
}
check(
  "sessions.changes stays valid JSON and is rewritten inside the string",
  parsed?.[0]?.description === "push to devserver.internal.example:3050" && parsed?.[0]?.path === "scripts/deploy.sh",
  changesOut
);
red("KAMPOC.GSQ.INTERNAL", "devserver.internal.example"); // matching is case-insensitive

// --- the survey's false positives: technical prose must not be corrupted ------------------------
for (const s of [
  "built llama.cpp from source",
  "guarded by window.confirm before the delete",
  "persisted through chrome.storage.sync",
  "connected to audioContext.destination",
  "restarted gx10-meet.service after the change",
  "rendered from template.potx",
  "read env.production at build time",
  "wrangler.jsonc now pins compatibility_date",
  "regenerated schema.prisma",
  "sqlite3.connect(path) in the loader",
  "replaced document.execCommand with the clipboard API",
]) {
  keep(s);
}

// --- exempt dotted names: they only look like hosts ---------------------------------------------
for (const d of [
  "networking.k8s.io",
  "app.kubernetes.io",
  "cert-manager.io",
  "socket.io",
  "harness.api.app",
  "chainlit.server.app",
  "asyncio.run",
  "subprocess.run",
  "window.location.host",
  "host.docker.internal",
  "BeatAction.link", // a SceneRef field on a BeatAction — code, not a domain
]) {
  cls(d, "exempt");
  keep(d);
}
cls("company.internal", "exempt"); // beats the .internal catch-all
cls("svc.cluster.local", "exempt");
cls("vllm-qwen3-27b.platform.svc.cluster.local", "exempt");
cls("gx10.local", "exempt");
cls("srv01.domain.local", "exempt");
cls("host.docker.internal", "exempt");
cls("internal.example", "exempt"); // every pseudonym this module emits
cls("client-a.example", "exempt");

// --- vendor domains: brand kept, resolvable domain dropped --------------------------------------
cls("github.com", "vendor");
red("github.com", "github.example");
red("gist.github.com", "gist.github.example");
red("docker.io", "dockerhub.example");
red("nvcr.io", "ngc.example");
red("audio-prod.api.fireworks.ai", "audio-prod.api.fireworks.example");
red("careers.openwebui.com", "careers.openwebui.example");
red("docs.boundaryless.io", "docs.boundaryless.example");
cls("kampoc.gsq.internal", "private");
cls("pageassist.xyz", "private");
cls("wanda-gpu-2.lat.internal.ru.com", "private");
cls("some-new-client.co.uk", "unclassified"); // untouched, but the report lists it
keep("some-new-client.co.uk");

// --- emails: the order is emails → hosts → IPs --------------------------------------------------
red("git@git.internal.ru.com", "git@git.internal.example"); // generic local part, host rewritten
red("kam@kamstar.net", "[email]");
keep("test@example.com"); // an exempt fixture domain keeps the whole address
red("admin@nexusos.local", "admin@nexusos.example");
red("zelda@nexusos.local", "[email]");
red("someone42@gmail.com", "[email]");
red("quentin@kapa.group", "[email]");
red("the remote is git@git.internal.ru.com and mail goes to kam@kamstar.net", "the remote is git@git.internal.example and mail goes to [email]");
keep("the `@crunch/content` package"); // npm scope: no local part
keep("pinned short-deck@1.0.0 and chrome@stable"); // versions
keep("use @tailwindcss/vite plugin");
// dotless ssh targets are off by default; PLAN §2 leaves the call to Kam
keep("ssh ks@evo and reboot");
red("ssh ks@evo and reboot", "ssh [email] and reboot", { sshTargets: true });
keep("ssh admin@gx10 to restart", { sshTargets: true }); // generic local, no domain to rewrite

// --- IPs ----------------------------------------------------------------------------------------
red("10.107.32.41:8000", "[ip]:8000");
red("bound to 212.13.234.30 in the gateway", "bound to [ip] in the gateway");
keep("served on 127.0.0.1:1235");
keep("resolver 8.8.8.8");
keep("upgraded to v1.2.3.4 of the plugin"); // the version-string negative
keep("sqlite 3.45.1");
keep("the sequence 1.2.3.4.5");
keep("999.1.1.1 is not an address");
keep("firmware 13.3.1.008 on the handset"); // a leading-zero octet is a serial, not an address

// --- leaks and the guard -------------------------------------------------------------------------
const leaky = "push to kampoc.gsq.internal, mail kam@kamstar.net, bind 10.107.32.41";
corpus.push(leaky);
const found = findLeaks(leaky);
check(
  "findLeaks names the rule that should have caught each one",
  found.map((l) => l.rule).join(",") === "alias:kampoc.gsq.internal,email,ip",
  found.map((l) => `${l.rule}@${l.offset}`).join(" ")
);
check("findLeaks is silent on clean text", findLeaks(redactText(leaky)).length === 0, JSON.stringify(findLeaks(redactText(leaky))));
// defence in depth: a private suffix inside a token whose last label is not a domain
const buried = "the backup lives at foo.kamstar.net.backup";
corpus.push(buried);
check(
  "a buried suffix HOST_RE cannot see is still reported as a residual",
  findLeaks(buried).some((l) => l.rule === "residual:kamstar.net"),
  findLeaks(buried).map((l) => l.rule).join(",") || "(none)"
);
red("the backup lives at foo.kamstar.net.backup", "the backup lives at foo.personal.example.backup");
check(
  "a residual needle mid-label is not a leak",
  findLeaks("xkamstar.network is a different thing").length === 0,
  findLeaks("xkamstar.network is a different thing").map((l) => l.rule).join(",") || "(none)"
);
check(
  "findDomains reports the unclassified ones redactText leaves alone",
  findDomains("see some-new-client.co.uk and github.com").map((d) => `${d.value}:${d.cls}`).join(" ") ===
    "some-new-client.co.uk:unclassified github.com:vendor",
  findDomains("see some-new-client.co.uk and github.com").map((d) => `${d.value}:${d.cls}`).join(" ")
);

// --- the properties the guard rests on -----------------------------------------------------------
let notIdempotent = 0;
let notClean = 0;
for (const s of corpus) {
  const once = redactText(s);
  if (redactText(once) !== once) notIdempotent++;
  if (findLeaks(once).length) notClean++;
}
check(`idempotence over all ${corpus.length} case inputs`, notIdempotent === 0, `${notIdempotent} differ on a second pass`);
check(`findLeaks(redactText(s)) is empty over all ${corpus.length} case inputs`, notClean === 0, `${notClean} still leak`);

// --- report ---------------------------------------------------------------------------------------
const extra = process.argv.slice(2);
if (extra.length) {
  const s = extra.join(" ");
  console.log(`classifyDomain → ${classifyDomain(s)}`);
  console.log(`redactText     → ${redactText(s)}`);
  console.log(`findLeaks      → ${findLeaks(s).map((l) => `${l.rule}@${l.offset}`).join(", ") || "(none)"}\n`);
}
let failed = 0;
for (const c of cases) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? "✓" : "✗"} ${c.label.padEnd(78)} ${c.detail}`);
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed) process.exit(1);
