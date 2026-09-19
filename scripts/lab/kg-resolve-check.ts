/**
 * The unit test for src/lib/kg/resolve.ts (`npm run lab:kg-resolve`): the name helpers, then one small
 * resolution on made-up sessions with a fake embedder, so every rule runs without the DB or Wanda.
 * Pure and offline. Add a case when a merge surprises you (docs/lab/07-entity-resolution.md, Try 5).
 */
import {
  cleanDisplayName,
  compactName,
  DEFAULT_PARAMS,
  isTechVariant,
  lexicalGuard,
  pickAliases,
  projectAliasCandidates,
  projectNameParts,
  resolveGraph,
  techAliasCandidates,
  techMap,
  type EmbedFn,
  type ResolveInput,
  type SessionExtraction,
} from "../../src/lib/kg/resolve";
import { canonicalKey } from "../../src/lib/kg/norm";
import type { EntityType, LlmRel } from "../../src/lib/kg/types";
import { KEYWORD_TECH } from "../../src/lib/tech";

type Case = { label: string; ok: boolean; detail: string };
const cases: Case[] = [];
const check = (label: string, ok: boolean, detail: unknown) => cases.push({ label, ok, detail: String(detail) });

// --- names --------------------------------------------------------------------------------------
check("compact: NodeIntakePage = Node Intake page", compactName("NodeIntakePage") === compactName("Node Intake page"), compactName("NodeIntakePage"));
check("compact: a dot between digits stays (3.6 ≠ 36)", compactName("qwen3.6") !== compactName("qwen36"), compactName("qwen3.6"));
check("variant: postgres spells PostgreSQL", isTechVariant("postgres", "PostgreSQL"), true);
check("variant: minio spells S3/MinIO", isTechVariant("minio", "S3/MinIO"), true);
check("not a variant: playwright is a member of Testing", !isTechVariant("playwright", "Testing"), false);
check("not a variant: paddleocr is a member of OCR", !isTechVariant("paddleocr", "OCR"), false);
const tm = (name: string) => techMap(name, KEYWORD_TECH);
check('tech-map: "PostgreSQL 16" is a variant of PostgreSQL', tm("PostgreSQL 16").kind === "variant", JSON.stringify(tm("PostgreSQL 16")));
check('tech-map: "React Router" is a member of React', tm("React Router").kind === "member", JSON.stringify(tm("React Router")));
check('tech-map: "React + TypeScript" is a list', tm("React + TypeScript").kind === "list", JSON.stringify(tm("React + TypeScript")));
check('tech-map: "React Query" (two labels, no list) is a member', tm("React Query").kind === "member", JSON.stringify(tm("React Query")));
check('guard: "FTS rebuild" / "FTS drop" share a word', lexicalGuard("FTS rebuild", "FTS drop") === "ok", lexicalGuard("FTS rebuild", "FTS drop"));
check('guard: "OpenAI-style API" / "Qwen3.6-27B-FP8" share nothing', lexicalGuard("OpenAI-style API", "Qwen3.6-27B-FP8") === "lexical", lexicalGuard("OpenAI-style API", "Qwen3.6-27B-FP8"));
check('guard: "OpenAI-compatible endpoint" is not OpenAI', lexicalGuard("OpenAI", "OpenAI-compatible endpoint") === "lexical" && lexicalGuard("Internal LLM Endpoint", "OpenAI-compatible endpoint") === "ok", lexicalGuard("OpenAI", "OpenAI-compatible endpoint"));
check('guard: "Qwen3.6-27B" / "Qwen3.8-27B" disagree on numbers', lexicalGuard("Qwen3.6-27B", "Qwen3.8-27B") === "numbers", lexicalGuard("Qwen3.6-27B", "Qwen3.8-27B"));
check('guard: "Qwen3.8-27B-FP8" / "qwen3.8-27b" may merge', lexicalGuard("Qwen3.8-27B-FP8", "qwen3.8-27b") === "ok", lexicalGuard("Qwen3.8-27B-FP8", "qwen3.8-27b"));
check(
  "name parts: head, codename, version",
  JSON.stringify(projectNameParts("House Rules (codename: pokeriment)")) === '["House Rules","pokeriment"]' &&
    projectNameParts("IT Asset Consolidator v2.0.0").includes("IT Asset Consolidator") &&
    projectNameParts("pptx-harness — FasterPPT").includes("FasterPPT"),
  `${JSON.stringify(projectNameParts("House Rules (codename: pokeriment)"))} ${JSON.stringify(projectNameParts("pptx-harness — FasterPPT"))}`
);
check("display: no @ survives", !/@/.test(["@dnd-kit", "xlsx@0.18.5", "Leading @ username block", "Move glossary to @crunch/content"].map(cleanDisplayName).join(" ")), ["@dnd-kit", "xlsx@0.18.5", "Leading @ username block"].map(cleanDisplayName).join(" | "));

// --- one resolution -------------------------------------------------------------------------------
const projects = [
  { id: 1, slug: "alpha", name: "Alpha — the demo", groupSlug: null, sessionCount: 3 },
  { id: 2, slug: "beta", name: "Beta", groupSlug: null, sessionCount: 2 },
];
const cands = projects.flatMap((p) => projectAliasCandidates(p, canonicalKey("Project", p.slug)));
for (const label of ["PostgreSQL", "Testing"]) {
  const surfaces = label === "PostgreSQL" ? ["postgres", "postgresql"] : ["playwright", "vitest"];
  cands.push(...techAliasCandidates(label, canonicalKey("Technology", label), surfaces));
}
cands.push({ key: canonicalKey("ExternalSystem", "LM Studio"), nodeKey: canonicalKey("ExternalSystem", "LM Studio"), surface: "LM Studio", tier: 0, n: 1 });
const { aliases } = pickAliases(cands);

type E = [name: string, type: EntityType, description?: string];
type R = [src: string, rel: LlmRel, dst: string];
const session = (sessionId: number, projectId: number, entities: E[], relations: R[]): SessionExtraction => ({
  sessionId,
  projectId,
  date: `2026-01-0${sessionId}`,
  extraction: {
    entities: entities.map(([name, type, description]) => ({ name, type, description: description ?? "" })),
    relations: relations.map(([src, rel, dst]) => ({ src, rel, dst, quote: `${src} ${rel} ${dst}`, field: "summary" })),
    dropped: [],
    stats: { entitiesIn: 0, relationsIn: 0, entitiesKept: 0, relationsKept: 0, droppedRelations: {}, droppedEntities: {}, downgraded: 0, created: 0 },
  },
});
const sessions = [
  session(1, 1, [["Alpha", "Project"], ["Node Intake page", "Component"], ["Postgres", "Technology"], ["Playwright", "Technology"], ["vLLM", "Technology"], ["ClubStore", "Component"], ["PgClubStore", "Component"]], [
    ["Alpha", "USES", "Postgres"],
    ["Node Intake page", "PART_OF", "Alpha"],
    ["PgClubStore", "PART_OF", "ClubStore"],
  ]),
  session(2, 1, [["Alpha", "Project"], ["NodeIntakePage", "Component"], ["PostgreSQL 16", "Technology"], ["vLLM", "ExternalSystem"], ["Beta", "ExternalSystem"], ["Gamma Suite", "Project"]], [
    ["NodeIntakePage", "DEPENDS_ON", "PostgreSQL 16"],
    ["Alpha", "DEPENDS_ON", "Beta"],
  ]),
  session(3, 1, [["Alpha", "Project"], ["vLLM", "Technology"], ["intake screen", "Component", "the intake form"], ["React + TypeScript", "Technology"]], [["Alpha", "USES", "vLLM"]]),
  session(4, 2, [["Beta", "Project"], ["intake form", "Component", "the intake form"], ["LM-Studio", "ExternalSystem"]], [["Beta", "DEPENDS_ON", "LM-Studio"]]),
];
// fake embeddings: units whose name starts with the same word point the same way; ClubStore/PgClubStore too
const direction = (text: string) => {
  const name = text.replace(/^[A-Za-z]+: /, "").split(" — ")[0].toLowerCase();
  if (name.includes("clubstore")) return 0;
  if (name.startsWith("intake")) return 1;
  return 2 + ([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % 50);
};
const fakeEmbed: EmbedFn = async (texts) =>
  texts.map((t) => {
    const v = new Float32Array(64);
    v[direction(t)] = 1;
    return v;
  });
const input: ResolveInput = {
  seeds: [
    ...projects.map((p) => ({ key: canonicalKey("Project", p.slug), type: "Project" as const, name: p.name, description: null, projectId: p.id })),
    { key: canonicalKey("Technology", "PostgreSQL"), type: "Technology", name: "PostgreSQL", description: null, projectId: null },
    { key: canonicalKey("Technology", "Testing"), type: "Technology", name: "Testing", description: null, projectId: null },
    { key: canonicalKey("ExternalSystem", "LM Studio"), type: "ExternalSystem", name: "LM Studio", description: null, projectId: null },
  ],
  aliases,
  projects,
  sessions,
  overrides: { merge: [], split: [], retype: {}, ban: [] },
  keywordTech: KEYWORD_TECH,
};

async function main() {
  const res = await resolveGraph(input, DEFAULT_PARAMS, fakeEmbed);
  const node = (key: string) => res.nodes.find((n) => n.key === key);
  const aliasOf = (key: string) => res.aliases.find((a) => a.key === key);
  const edge = (src: string, rel: string, dst: string) => res.edges.find((e) => e.src === src && e.rel === rel && e.dst === dst);
  const pg = canonicalKey("Technology", "PostgreSQL");
  check("seed alias: Postgres → PostgreSQL", aliasOf(canonicalKey("Technology", "Postgres"))?.nodeKey === pg, JSON.stringify(aliasOf(canonicalKey("Technology", "Postgres"))));
  check("tech-map: PostgreSQL 16 → PostgreSQL", aliasOf(canonicalKey("Technology", "PostgreSQL 16"))?.how === "tech-map", JSON.stringify(aliasOf(canonicalKey("Technology", "PostgreSQL 16"))));
  const [spaced, joined] = [aliasOf(canonicalKey("Component", "Node Intake page", "alpha")), aliasOf(canonicalKey("Component", "NodeIntakePage", "alpha"))];
  const intakeNode = spaced?.nodeKey ?? "";
  check(
    "compact fold: NodeIntakePage and Node Intake page are one node",
    !!spaced && spaced.nodeKey === joined?.nodeKey && [spaced.how, joined.how].includes("compact"),
    `${spaced?.how} / ${joined?.how} → ${intakeNode}`
  );
  check("member: Playwright is its own node, linked to Testing", !!node(canonicalKey("Technology", "Playwright")) && !!edge(canonicalKey("Technology", "Playwright"), "RELATES_TO", canonicalKey("Technology", "Testing")), res.report.techMembers.map((m) => m.name).join(","));
  check("list: React + TypeScript is dropped", res.report.techLists.some((l) => l.name === "React + TypeScript"), JSON.stringify(res.report.techLists));
  check("consensus: vLLM is one Technology node", !!node(canonicalKey("Technology", "vLLM")) && !node(canonicalKey("ExternalSystem", "vLLM")), JSON.stringify(res.report.consensus));
  check("catalog: an ExternalSystem named Beta is the Beta project", res.report.toProject.some((t) => t.name === "Beta") && !!edge(canonicalKey("Project", "alpha"), "DEPENDS_ON", canonicalKey("Project", "beta")), JSON.stringify(res.report.toProject));
  check("off the catalog: Project Gamma Suite becomes an ExternalSystem", !!node(canonicalKey("ExternalSystem", "Gamma Suite")), res.report.unknownProjects.map((u) => u.name).join(","));
  check("seed compact: LM-Studio is LM Studio", aliasOf(canonicalKey("ExternalSystem", "LM-Studio"))?.nodeKey === canonicalKey("ExternalSystem", "LM Studio"), JSON.stringify(aliasOf(canonicalKey("ExternalSystem", "LM-Studio"))));
  const club = res.report.pairs.find((p) => [p.a.name, p.b.name].sort().join() === "ClubStore,PgClubStore");
  check("co-occurrence: ClubStore / PgClubStore (one session) never merge", club?.outcome === "cooccur", JSON.stringify(club && { cos: club.cos, outcome: club.outcome }));
  const scoped = res.report.pairs.find((p) => [p.a.name, p.b.name].sort().join() === "intake form,intake screen");
  check("project scope: alpha's intake screen and beta's intake form are never compared", !scoped, scoped ? scoped.outcome : "no pair");
  check("edges: USES and PART_OF, evidence = sessions", edge(canonicalKey("Project", "alpha"), "USES", pg)?.sessions.length === 1 && !!edge(intakeNode, "PART_OF", canonicalKey("Project", "alpha")) && !!edge(intakeNode, "DEPENDS_ON", pg), res.edges.filter((e) => e.source === "llm" && e.rel !== "MENTIONS").map((e) => `${e.src} ${e.rel} ${e.dst}`).join(" | "));
  check("mentions: a session names its own project without a MENTIONS edge", !edge(canonicalKey("Session", "1"), "MENTIONS", canonicalKey("Project", "alpha")) && !!edge(canonicalKey("Session", "2"), "MENTIONS", canonicalKey("Project", "beta")), res.report.edges.sessionMentions);

  const withSplit = await resolveGraph({ ...input, overrides: { ...input.overrides, split: ["Component:alpha/NodeIntakePage"] } }, DEFAULT_PARAMS, fakeEmbed);
  check("split: a key split alone skips the compact fold", withSplit.aliases.find((a) => a.key === canonicalKey("Component", "NodeIntakePage", "alpha"))?.how === "exact", JSON.stringify(withSplit.aliases.find((a) => a.key === canonicalKey("Component", "NodeIntakePage", "alpha"))));
  const unscoped = await resolveGraph(input, { ...DEFAULT_PARAMS, projectScope: false }, fakeEmbed);
  check("--no-project-scope: the two intake units merge across projects", unscoped.report.pairs.some((p) => p.outcome === "merged" && [p.a.name, p.b.name].sort().join() === "intake form,intake screen"), unscoped.report.pairs.map((p) => `${p.a.name}~${p.b.name}:${p.outcome}`).join(" | "));

  let failed = 0;
  for (const c of cases) {
    if (!c.ok) failed++;
    console.log(`${c.ok ? "✓" : "✗"} ${c.label.padEnd(78)} ${c.detail.length > 120 ? c.detail.slice(0, 117) + "…" : c.detail}`);
  }
  console.log(`\n${cases.length - failed}/${cases.length} passed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
