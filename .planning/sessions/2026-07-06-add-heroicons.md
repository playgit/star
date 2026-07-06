# Session: Add Heroicons across the dashboard UI

**Date:** 2026-07-06
**Branch:** main

## Summary

Added icons site-wide using `@heroicons/react` (the Tailwind Labs icon set — chosen because the user asked for "tailwind ones" and it renders as plain inline SVG, keeping the zero-client-JS server-component architecture intact). The centerpiece is a category→icon map covering the 11 project categories from the enrich prompt, surfaced in every `CategoryBadge` and in the `/projects` filter chips. Also iconified the header nav + brand mark, overview stat tiles, search controls, day-nav chevrons, and the meta indicator rows on project/session detail pages. Style is "sized to context": 24px outline set for nav and stat tiles, 16px solid micros (`size-3`/`size-4`) inside pills, badges, and buttons. All icons inherit color via `currentColor` and wear ink/accent/good tokens per the design rules. Verified with tsc, eslint, and by curling every page type against the running dev server and checking the SSR'd SVGs.

## Changes

- `src/components/icons.tsx` — **new**: `CATEGORY_ICONS` map (11 categories → 16/solid Heroicons, `FolderIcon` fallback) and `CategoryIcon` component. Keys mirror the category vocabulary in `scripts/enrich.ts:98` (no TS enum exists — keep them in sync).
- `src/components/ui.tsx` — `CategoryBadge` now renders `CategoryIcon` before the text; `StatTile` gained an optional `icon?: React.ReactNode` prop rendered top-right (`[&>svg]:size-5 text-ink-3`).
- `src/app/layout.tsx` — `NAV` entries carry `Icon` (Home/RectangleStack/CpuChip/MagnifyingGlass, 24 outline at `size-4`); brand `✦` glyph replaced with `StarIcon` (16 solid) in the accent-soft square.
- `src/app/page.tsx` — the 5 stat tiles pass icons (RectangleStack/Bolt/CalendarDays/Clock/CpuChip); "all projects →" text arrow replaced with `ArrowRightIcon`.
- `src/app/projects/page.tsx` — magnifying glass inset in the search input (relative wrapper + `pl-9`); category `FilterChip`s take an `icon` prop and show `CategoryIcon`; `✕ clear` → `XMarkIcon`.
- `src/app/search/page.tsx` — `MagnifyingGlassIcon` in the Search submit button.
- `src/app/day/[date]/page.tsx` — `←`/`→` day-nav text arrows replaced with `ChevronLeftIcon`/`ChevronRightIcon`.
- `src/app/projects/[slug]/page.tsx` — meta line icons: `FolderIcon` on path, `CheckCircleIcon` (`text-good`) for "git repo" / `MinusCircleIcon` for "not under git", `CalendarDaysIcon` on the session span.
- `src/app/sessions/[id]/page.tsx` — `CalendarDaysIcon` on date, `HashtagIcon` on commit hash; the `⎇` branch glyph deliberately kept (Heroicons has no git-branch icon).
- `src/app/globals.css` — added `--color-good: var(--good)` to the `@theme inline` block; `--good` existed as a raw CSS var but was never bridged to Tailwind, so `text-good` was a silent no-op before this.
- `package.json` / `package-lock.json` — added `@heroicons/react`.
- `CLAUDE.md` — pre-existing edit (from before this session): removed the `@AGENTS.md` include line.

## Decisions & Rationale

- **Heroicons over lucide/react-icons** → user asked for "tailwind ones"; Heroicons is Tailwind Labs' official set and works in server components with no client JS.
- **Sized-to-context mixing** (24/outline for nav+tiles, 16/solid micros in pills) → user picked this over all-outline/all-solid; matches how Tailwind's own UIs mix the sets.
- **Kept `⎇` for git branch** → Heroicons ships no git-branch icon; a lookalike (e.g. ShareIcon) would be misleading.
- **No icons in `SessionItem` rows or fork badges** → icon-per-row in dense lists is noise; deliberately left as typographic labels.
- **Category icon map lives in `icons.tsx`, keyed on enrich-prompt strings** → there is no shared TS enum for categories; the prompt in `scripts/enrich.ts` is the single source of truth, so any category vocabulary change must update both.

## Remaining Work

None — work is complete. Optional follow-ups, in priority order:

- Visual QA in the browser (this session verified via SSR'd HTML + tsc/lint; the Playwright MCP browser was locked by another session so no screenshots were taken).
- Consider surfacing `git_url` in the UI with an external-link icon — currently no external links exist anywhere on the site.

## Resumption Context

Key files to review when picking this up:
- `src/components/icons.tsx` — the category→icon map
- `src/components/ui.tsx` — `CategoryBadge` / `StatTile` primitives
- `scripts/enrich.ts` (category vocabulary the icon map mirrors)

Suggested opening prompt for next session:
> "The Star dashboard now has Heroicons throughout (see .planning/sessions/2026-07-06-add-heroicons.md). The category→icon map is in src/components/icons.tsx, keyed on the category strings from scripts/enrich.ts. I'd like to [next task]."
