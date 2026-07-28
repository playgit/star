---
kind: project-brief
title: CollabMD
project: collabmd
sessions_through: 2026-06-26
generated: 2026-07-28
---

**What it is** — CollabMD provides realtime collaboration for local Markdown folders, diagrams, and git-backed docs without migrating the files anywhere: teams keep their existing folder structure and edit together in a browser. The recorded sessions centre on a companion macOS menu-bar Electron app — the Desktop Coordinator — that launches CollabMD collaboration sessions as sandboxed Docker containers (one picked folder = one container = one host port, each with a generated per-session secret and a LAN share link).

**Evolution** — All five sessions land on a single day, 2026-06-26. The day opened by turning a recorded product-discussion transcript into a complete design and a seven-session roadmap for the coordinator app. Sessions 1–3 of that roadmap then executed back to back: first a runnable menu-bar-only Electron scaffold with Docker awareness (whose hardest bug turned out to be `ELECTRON_RUN_AS_NODE=1` lingering in the shell environment, masquerading as an Electron ESM import bug); then automated building of the `collabmd:local` image from the repo source with streamed build progress and a serialized guard so concurrent ensures share one build; then the full single-session launch path — pick folder, ensure image, allocate port, mint secret, `docker run`, poll to healthy, and open the browser pre-authenticated, verified end-to-end against real Docker. In parallel, a fix landed in CollabMD itself: the "Share / copy link" button failed over plain HTTP because `navigator.clipboard` only exists in secure contexts, so a `document.execCommand('copy')` fallback now makes LAN sharing work.

**Key decisions**
- Electron + Node for the coordinator over Tauri or native Swift, to reuse the team's JavaScript skills, drive Docker via `child_process`, and get the menu-bar UX from the Tray API without new languages.
- A standalone `desktop/` package with its own manifest and lockfile rather than npm workspaces, so the repo's architecture-guardrail tests (which scan only `src/`) and test runner stay untouched.
- LAN share link first, Cloudflare tunnel deferred — the user explicitly chose local-network sharing over a public HTTPS tunnel for v1.
- Strict secret containment: the per-session secret and the URL carrying it never reach the Electron renderer; the browser is opened from the main process via `shell.openExternal`.
- Clipboard fixed with an `execCommand` fallback rather than forcing HTTPS, because it is the minimal change requiring no new infrastructure.
- Environment fixed rather than code worked around when Electron imports returned launcher-stub strings — the diagnosis (`ELECTRON_RUN_AS_NODE`) kept the code faithful to the plan.

**Current state** — CollabMD itself runs in Docker and is shareable across the LAN with a working copy-link button. The Desktop Coordinator has completed milestones M0–M3 (sessions 1–3 of 7): it scaffolds, detects Docker, builds the image with live progress, and launches a single authenticated session on localhost, all gate-verified against real Docker. It is a working prototype, not yet packaged or multi-session.

**Open threads**
- Coordinator sessions 4–7 remain: LAN share link surfacing, multi-session management with reconciliation, edge cases and tests, and app packaging.
- Off-LAN/external sharing (the tunnel/HTTPS path) was deliberately deferred and is still unbuilt.
- Carry-forward gotcha for future sessions: GUI/harness launches need `ELECTRON_RUN_AS_NODE` unset.
