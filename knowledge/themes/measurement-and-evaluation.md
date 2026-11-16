---
kind: theme
title: Measurement and evaluation
generated: 2026-11-16
---

A thread that sharpened through 2026 is the refusal to ship a claim without a number behind it,
and the willingness to publish the number when it says "no difference" or "not yet".

[Star](/projects/star) is the clearest case, because it was built partly as a course. Every
retrieval layer is scored on a hand-validated set of 45 questions whose answers were found by SQL
over the raw text, never by the systems under test. Hybrid search reaches recall@10 of 0.91, about
double the original keyword search but not measurably above semantic search alone. Equal-weight
graph fusion cut recall@10 from 0.88 to 0.75, so it stays off by default. A LoRA fine-tune added no
knowledge and stays unshipped. New fusion settings were adopted only as a pair, under a rule written
down before the measurement that each setting alone had failed.

[gx10-platform](/projects/gx10-platform) applies the same discipline to hardware: its long-context
benchmark shipped 64k context rather than 256k, because no caller sends more than about 51K tokens.

Rebuilds are measured against what they replace. The [Campaign briefing
tool](/projects/campaign-brief) ran its source prototype headlessly over 17 fixture briefs and
compares every engine result with those recordings byte for byte. Each deliberate difference is a
listed divergence with its own test, and the 144 field conditions translated to data were checked
by 62,871 differential comparisons. [auto-ontology](/projects/auto-ontology) measured the unchanged
upstream project on its vendor's own eval harness first, as the yardstick for its on-prem port.

[Compass](/projects/gods-eye)'s Vitals harness grades itself. It recalled 21 of its proposal's 28
rules in calibration, and its first comparison against the team's own action lists covered 87% of
their rows, a verdict it records as "not yet". [Clarity](/projects/action-tracker) scores its
pipeline on a synthetic gold set, and the fake model that runs in CI answers one case badly on
purpose to prove the validators feed the score. A real-model run gates its next release. Its
confidentiality check counts only if it first catches a planted string.

The pattern repeats at smaller scale. [RISE Interactive](/projects/RISE-interactive) fixed the defects
in its admin figures before writing any help text for them. [SLS 2026](/projects/sls-2026) tuned its
game with a seeded simulator over 69,600 games and recorded an unwelcome result rather than tuning it
away. [marvin-base](/projects/marvin-base) kept a smaller translation model after a bake-off, because
the larger one paraphrased where bank and legal documents need literal fidelity.
