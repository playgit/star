/**
 * The unit test for scripts/lib/session-files.ts (`npm run lab:session-moves`). It checks which row a
 * moved session log takes over (planMoves), which folders count as projects (chooseProjectDirs, and
 * the real walk over a temp dir of real symlinks), which files count as logs (sessionFiles), and the
 * archived→written-at path the eval resolves (canonicalSessionPath). Offline, no DB. Everything is made
 * up, and the temp dir is removed at the end.
 *
 * Why it exists: before planMoves, archiving a roadmap looked like deleting its logs. Ingest pruned
 * the rows, and their enrichment and kg_raw cascaded away (305 sessions on 2026-10-09). Add a case
 * when a move surprises you.
 *
 * Usage: npm run lab:session-moves
 */
import fs from "fs";
import os from "os";
import path from "path";
import {
  canonicalSessionPath,
  chooseProjectDirs,
  planMoves,
  projectDirs,
  sessionFiles,
  sessionFingerprint,
  type MoveFile,
  type MoveRow,
  type ProjectCandidate,
  type SessionTextCols,
} from "../lib/session-files";

type Case = { label: string; ok: boolean; detail: string };
const cases: Case[] = [];
const check = (label: string, ok: boolean, detail = "") => cases.push({ label, ok, detail });

// --- planMoves ----------------------------------------------------------------------------------

const P = "/r/_Dev/app/.planning";
const live = (f: string) => `${P}/sessions/${f}`;
const arch = (roadmap: string, f: string) => `${P}/archive/${roadmap}/sessions/${f}`;

/** A world: the files ingest found, the rows the DB holds, and what exists on disk. */
function moves(files: MoveFile[], rows: MoveRow[], extraOnDisk: string[] = []) {
  const onDisk = new Set([...files.map((f) => f.path), ...extraOnDisk]);
  const byPath = new Map(rows.map((r) => [r.file_path, r.id]));
  return planMoves({ files, rows, rowAt: (p) => byPath.get(p), exists: (p) => onDisk.has(p) });
}
const file = (p: string, fp: string): MoveFile => ({ path: p, name: path.basename(p), fp });
const row = (id: number, p: string, fp: string): MoveRow => ({ id, file_path: p, fp });
const said = (r: ReturnType<typeof moves>) =>
  JSON.stringify({ moves: r.moves.map((m) => `${m.id}→${m.to.replace(P, "…")} (${m.how})`), ambiguous: r.ambiguous.map((a) => a.rows) });
function expectMoves(label: string, r: ReturnType<typeof moves>, want: { id: number; to: string; how?: string }[], ambiguous = 0) {
  const ok =
    r.moves.length === want.length &&
    want.every((w) => r.moves.some((m) => m.id === w.id && m.to === w.to && (!w.how || m.how === w.how))) &&
    r.ambiguous.length === ambiguous;
  check(label, ok, said(r));
}

const x = "2026-10-02-x.md";
expectMoves("plain archive: the row follows its log", moves([file(arch("ui", x), "A")], [row(1, live(x), "A")]), [
  { id: 1, to: arch("ui", x), how: "same text" },
]);
expectMoves("moved, then edited: the row follows (its old file is gone)", moves([file(arch("ui", x), "A2")], [row(1, live(x), "A")]), [
  { id: 1, to: arch("ui", x), how: "file gone" },
]);
expectMoves(
  "name reused after an archive: A's row follows A, the new live B gets none",
  moves([file(live(x), "B"), file(arch("ui", x), "A")], [row(1, live(x), "A")]),
  [{ id: 1, to: arch("ui", x), how: "same text" }]
);
expectMoves(
  "ingest ran between the archive and the reuse: nothing moves (B is new)",
  moves([file(live(x), "B"), file(arch("ui", x), "A")], [row(1, arch("ui", x), "A")]),
  []
);
expectMoves(
  "two archives of one roadmap (foo, foo-2): the matching text wins, the other is new",
  moves([file(arch("foo", x), "A"), file(arch("foo-2", x), "C")], [row(1, live(x), "A")]),
  [{ id: 1, to: arch("foo", x), how: "same text" }]
);
expectMoves(
  "two edited copies of one gone log: no guess",
  moves([file(arch("foo", x), "A1"), file(arch("foo-2", x), "A2")], [row(1, live(x), "A")]),
  [],
  2
);
expectMoves("two rows with the same text: no guess", moves([file(arch("ui", x), "A")], [row(1, live(x), "A"), row(2, `${P}/old/${x}`, "A")]), [], 1);
expectMoves("unarchive: the row comes back to the live folder", moves([file(live(x), "A")], [row(1, arch("ui", x), "A")]), [
  { id: 1, to: live(x), how: "same text" },
]);
expectMoves(
  "project moved between roots: the row follows",
  moves([file(`/r/_PRJ/app/.planning/sessions/${x}`, "A")], [row(1, live(x), "A")]),
  [{ id: 1, to: `/r/_PRJ/app/.planning/sessions/${x}`, how: "same text" }]
);
expectMoves(
  "an old alias path that still resolves: the row moves to the real path",
  moves([file(`/r/_Dev/real/.planning/sessions/${x}`, "A")], [row(1, `/r/_Dev/alias/.planning/sessions/${x}`, "A")], [
    `/r/_Dev/alias/.planning/sessions/${x}`,
  ]),
  [{ id: 1, to: `/r/_Dev/real/.planning/sessions/${x}`, how: "same text" }]
);
expectMoves("a new log: nothing moves", moves([file(live("2026-10-09-new.md"), "N")], [row(1, live(x), "A")], [live(x)]), []);
expectMoves("a deleted log: nothing moves (the prune guard holds the row)", moves([], [row(1, live(x), "A")]), []);
expectMoves("an unchanged log: nothing moves", moves([file(live(x), "A")], [row(1, live(x), "A")]), []);
expectMoves("a log whose name changed: nothing moves (different name, so a new row)", moves([file(live("2026-10-02-y.md"), "A")], [row(1, live(x), "A")]), []);
expectMoves(
  "a row still sitting on its own matching file is not stolen by a copy",
  moves([file(live(x), "A"), file(arch("ui", x), "A")], [row(1, live(x), "A")]),
  []
);
{
  // The "no row here" check is global: file_path is unique across projects, not per project.
  const files = [file(arch("ui", x), "A")];
  const r = planMoves({ files, rows: [row(1, live(x), "A")], rowAt: (p) => (p === arch("ui", x) ? 99 : undefined), exists: () => false });
  check("a path another project's row already holds is never a move target", r.moves.length === 0, said(r));
}

// --- fingerprint ----------------------------------------------------------------------------------

const cols: SessionTextCols = {
  title: "Evidence highlights",
  date: "2026-10-02",
  slug: "evidence-highlights",
  branch: "main",
  commit_hash: null,
  summary: "Did the thing.",
  changes: "[]",
  decisions: null,
  remaining_work: null,
  resumption: null,
  word_count: 120,
};
check("fingerprint: the same columns give the same hash", sessionFingerprint(cols) === sessionFingerprint({ ...cols }));
check("fingerprint: an edited summary changes it", sessionFingerprint(cols) !== sessionFingerprint({ ...cols, summary: "Did another thing." }));
check("fingerprint: null and an empty string differ", sessionFingerprint(cols) !== sessionFingerprint({ ...cols, decisions: "" }));

// --- canonicalSessionPath -------------------------------------------------------------------------

const canon = (p: string, want: string) => check(`canonical: ${p}`, canonicalSessionPath(p) === want, canonicalSessionPath(p));
canon("sls-2026/.planning/archive/yoda-day1-v2/sessions/2026-09-16-yoda.md", "sls-2026/.planning/sessions/2026-09-16-yoda.md");
canon("/abs/app/.planning/archive/r/sessions/f.md", "/abs/app/.planning/sessions/f.md");
canon("app/.planning/sessions/f.md", "app/.planning/sessions/f.md");
canon("app/.planning/archive/a/b/sessions/f.md", "app/.planning/archive/a/b/sessions/f.md");
canon("app/.planning/archive/r/sessions/sub/f.md", "app/.planning/archive/r/sessions/sub/f.md");

// --- chooseProjectDirs (made-up links) -----------------------------------------------------------

const cand = (name: string, real: string | null, isLink = false, isDir = true, rootLabel = "_Dev"): ProjectCandidate => ({
  rootLabel,
  name,
  path: `/r/${rootLabel}/${name}`,
  isLink,
  real,
  isDir,
});
const roots = { skipReals: ["/r/_Dev/starnest"], rootReals: ["/r/_Dev", "/r/_PRJ"] };
{
  const c = chooseProjectDirs([cand("open-translate", "/r/_Dev/sovereign-translate", true), cand("sovereign-translate", "/r/_Dev/sovereign-translate")], roots);
  check(
    "an alias sorted before its target: the real folder wins",
    c.dirs.length === 1 && c.dirs[0].slug === "sovereign-translate" && c.dropped.some((d) => d.path.endsWith("open-translate")),
    JSON.stringify(c.dirs.map((d) => d.slug))
  );
}
{
  const c = chooseProjectDirs([cand("gx10-meet", "/r/gx10/gx10-meet", true)], roots);
  check(
    "a symlinked project outside the roots is read, under its link path",
    c.dirs.length === 1 && c.dirs[0].path === "/r/_Dev/gx10-meet" && !c.warnings.length,
    JSON.stringify(c.dirs)
  );
}
{
  const c = chooseProjectDirs([cand("b-link", "/r/gx10/x", true), cand("a-link", "/r/gx10/x", true)], roots);
  check("two links to one folder: the first by name, with a warning", c.dirs.length === 1 && c.dirs[0].slug === "a-link" && c.warnings.length === 1, JSON.stringify(c));
}
{
  const c = chooseProjectDirs([cand("to-starnest", "/r/_Dev/starnest", true)], roots);
  check("a link to a skipped entry stays skipped", c.dirs.length === 0 && c.dropped.length === 1, JSON.stringify(c.dropped));
}
{
  const c = chooseProjectDirs([cand("home", "/r", true), cand("prj", "/r/_PRJ", true)], roots);
  check("a link to a root, or above one, is left out", c.dirs.length === 0 && c.dropped.length === 2, JSON.stringify(c.dropped));
}
{
  const c = chooseProjectDirs([cand("dead", null, true, false)], roots);
  check("a broken link is unreachable (its rows are held, not pruned)", c.dirs.length === 0 && c.unreachable.length === 1, JSON.stringify(c));
}
{
  const c = chooseProjectDirs([cand("notes", "/r/elsewhere/notes.txt", true, false)], roots);
  check("a link to a file is not a project", c.dirs.length === 0 && c.unreachable.length === 0 && c.dropped.length === 0, JSON.stringify(c));
}
{
  const c = chooseProjectDirs([cand("open-webui", "/r/_Dev/open-webui"), cand("open-webui", "/r/_PRJ/open-webui", false, true, "_PRJ")], roots);
  check("one name in two roots: both read, as before, with a warning", c.dirs.length === 2 && c.warnings.length === 1, JSON.stringify(c.warnings));
}

// --- the real walk, on a temp dir of real files and links ----------------------------------------

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "star-session-moves-"));
try {
  const w = (p: string, s = "x") => {
    fs.mkdirSync(path.dirname(path.join(tmp, p)), { recursive: true });
    fs.writeFileSync(path.join(tmp, p), s);
  };
  const app = "root/app/.planning";
  w(`${app}/sessions/2026-10-01-a.md`, "A");
  w(`${app}/sessions/2026-10-01-creds.local.md`, "secret");
  w(`${app}/sessions/._2026-10-01-a.md`, "resource fork");
  w(`${app}/archive/ui/sessions/2026-10-02-d.md`, "D");
  w(`${app}/archive/ui/DIGEST.md`, "digest");
  w(`${app}/archive/ui/PLAN.md`, "plan");
  w(`${app}/archive/ui/TRACKER.md`, "tracker");
  w(`${app}/archive/ui/prompts/session-1.md`, "prompt");
  w(`${app}/archive/2026-05-26-spec.md`, "a loose spec, not a log");
  w(`${app}/archive/copy/sessions/2026-10-01-a.md`, "A"); // byte-identical to the live one
  w(`${app}/archive/twice/sessions/2026-10-02-d.md`, "D, edited"); // same name, different text
  w(`${app}/archive/zz-copy/sessions/2026-10-02-d.md`, "D, edited"); // a copy of that copy

  const got = sessionFiles(path.join(tmp, "root/app"));
  const names = got.files.map((f) => `${f.archive ?? "live"}/${f.name}`);
  check(
    "sessionFiles: live + archived logs only (no DIGEST/PLAN/TRACKER/prompts/loose files/*.local.md/dot-files)",
    JSON.stringify(names) === JSON.stringify(["live/2026-10-01-a.md", "twice/2026-10-02-d.md", "ui/2026-10-02-d.md"]),
    JSON.stringify(names)
  );
  check("sessionFiles: byte-identical copies are skipped (one of the live log, one of an archived log)", got.copiesSkipped === 2, String(got.copiesSkipped));
  check("sessionFiles: two different logs with one name warn", got.warnings.length === 1, got.warnings.join(" | "));
  check("sessionFiles: no project folder is not an error", sessionFiles(path.join(tmp, "root/nothing")).files.length === 0);

  // Roots with a real project, an alias of it, a project outside the roots, a dead link, a file
  // link, a skipped entry and a link to it, a dot folder.
  fs.mkdirSync(path.join(tmp, "root/real/.planning/sessions"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "outside/ext"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "root/skipme"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "root/.hidden"), { recursive: true });
  w("outside/file.txt");
  fs.symlinkSync(path.join(tmp, "root/real"), path.join(tmp, "root/alias"));
  fs.symlinkSync(path.join(tmp, "outside/ext"), path.join(tmp, "root/ext"));
  fs.symlinkSync(path.join(tmp, "nowhere"), path.join(tmp, "root/dead"));
  fs.symlinkSync(path.join(tmp, "outside/file.txt"), path.join(tmp, "root/file-link"));
  fs.symlinkSync(path.join(tmp, "root/skipme"), path.join(tmp, "root/to-skipme"));
  fs.symlinkSync(path.join(tmp, "root"), path.join(tmp, "root/loop-to-root"));
  const walk = projectDirs({ roots: [{ label: "R", path: path.join(tmp, "root") }, { label: "Gone", path: path.join(tmp, "missing") }], skipEntries: ["skipme"] });
  const slugs = walk.dirs.map((d) => d.slug);
  check(
    "projectDirs: real folders + links outside the roots; alias, dead, file, skipped and root links out",
    JSON.stringify(slugs) === JSON.stringify(["app", "ext", "real"]),
    JSON.stringify(slugs)
  );
  check("projectDirs: the dead link is reported unreachable", walk.unreachable.map((u) => u.name).join() === "dead", JSON.stringify(walk.unreachable));
  check("projectDirs: a missing root is reported, not skipped", walk.missingRoots.length === 1, JSON.stringify(walk.missingRoots));
  check(
    "projectDirs: a linked project keeps its link path",
    walk.dirs.find((d) => d.slug === "ext")?.path === path.join(tmp, "root/ext"),
    walk.dirs.find((d) => d.slug === "ext")?.path ?? "(none)"
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// --- report -----------------------------------------------------------------------------------
let failed = 0;
for (const c of cases) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? "✓" : "✗"} ${c.label.padEnd(100)} ${c.ok ? "" : c.detail}`);
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed) process.exit(1);
