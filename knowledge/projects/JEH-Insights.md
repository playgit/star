---
kind: project-brief
title: JEH Insights - Research Portal
project: JEH-Insights
sessions_through: 2026-06-23
generated: 2026-07-28
---

**What it is** — JEH Insights is a static research portal that presents enterprise data research themes as interactive infographics, downloadable markdown documents, and — increasingly its main content — a family of strategic-briefing slide decks built on a shared in-browser presentation engine. It serves internal leadership audiences (architecture, PMO, process transformation, cybersecurity, innovation) with research-derived presentations. Plain HTML/CSS/JS with Chart.js; no framework.

**Evolution** — Work started in March 2026 with individual monolithic HTML decks (IDG, DS, then a 22-slide ARCH deck for an Architecture CoE Summit). The pivotal move was refactoring those 2,000–3,000-line files into a shared engine (`presentations/engine/`) providing navigation, keyboard shortcuts, presenter mode with timer, notes, and cross-tab sync, with each deck reduced to a `content.js` + `theme.css` + thin HTML shell. New decks then became cheap: BPT "Process Reimagined" (March), SPG "PMO Reimagined" distilled from a ~15,000-word deep research report (April), Cyber "Defending at AI Speed" (May), and a 23-slide "Art of the Possible" Innovation Day keynote (June). April also brought a homepage redesign making presentation cards the primary content, a responsive typography overhaul using `clamp()`, and an editorial pass stripping AI-sounding rhetoric. A recurring pattern emerged: author a self-contained deep-research prompt, run it in an external tool, then distill the output into a deck.

**Key decisions**
- Refactored to a shared presentation engine rather than keeping per-deck monoliths, so navigation/presenter features are built once and each new deck is only content plus a theme.
- Responsive sizing via `clamp()` with viewport-relative middle values instead of media-query breakpoints, because it scales smoothly across all screens rather than jumping.
- Every deck gets a distinct accent palette (cyan, indigo, teal, rose, blue/gold, red/amber, violet/emerald) so briefings are visually distinguishable; new palettes are chosen to avoid existing ones.
- Chart.js defaults set globally (font size 14) rather than per-chart, to keep all decks consistent and avoid hardcoded values scattered across presentations.
- Banned the "This is not X — it is Y" negation-rhetoric pattern and saved the preference as a persistent feedback memory, because it reads as AI-generated text; direct statements replace it.
- Deep-research prompts are written tool-agnostic and self-contained (research themes woven into the preamble, uniform question structure per topic) so they run in any research tool.

**Current state** — Seven decks (IDG, DS, ARCH, BPT, SPG, Cyber, AOP) sit behind a card-based homepage; the newest decks were verified end-to-end via Playwright at 1920×1080 (all slides render, charts initialize, presenter mode works). Content-complete and committed; sessions record commits but no push/deploy step.

**Open threads**
- The older decks (BPT, IDG, DS, ARCH) were never audited for the banned negation-rhetoric pattern; only SPG was cleaned.
- The em-dash → hyphen replacement left awkward spacing in some section labels (e.g. `01 -PORTFOLIO INTELLIGENCE`).
- Optional AOP follow-ups: currency choice (€ vs $) against the sources, slide screenshots like SPG has, and adding the deck to any canonical presentation index.
