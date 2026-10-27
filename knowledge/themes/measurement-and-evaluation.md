---
kind: theme
title: Measurement and evaluation
generated: 2026-10-27
---

A thread that sharpened through 2026 is the refusal to ship a claim without a number behind it,
and the willingness to publish the number when it says "no difference".

[Star](/projects/star) is the clearest case, because it was built partly as a course. Every
retrieval layer is scored on a hand-validated set of 45 questions whose answers were found by SQL
over the raw text, never by the systems under test. Hybrid search reaches recall@10 of 0.91, about
double the original keyword search but level with semantic search alone. Equal-weight graph fusion
cut recall@10 from 0.88 to 0.75, so it stays off by default. A LoRA fine-tune added no knowledge
and stays unshipped. New fusion settings were adopted only as a pair, under a rule written down
before the measurement that each setting alone had failed.

[gx10-platform](/projects/gx10-platform) applies the same discipline to hardware. Its long-context
benchmark traced a vendor's advertised speed to a checkpoint the box does not run, found decode
speed tracking active parameters more than the engine, and shipped 64k context rather than 256k
because no caller sends more than about 51K tokens.

[Action Tracker](/projects/action-tracker) scores its pipeline on a synthetic gold set, with forwarded
asks counted as their own figure. The fake model that runs in CI answers one case badly on purpose,
to prove the validators feed the score, and a real-model run gates the next release. Its
confidentiality check is held to the same standard: it counts only if it first catches a planted
string.

The pattern repeats at smaller scale. [RISE Interactive](/projects/RISE-interactive) fixed eleven
defects in its admin figures before writing any help text for them, and recomputed every worked
number in its statistics lessons before publishing. [SLS 2026](/projects/sls-2026) tuned its game
with a seeded simulator over 69,600 games and recorded an unwelcome result rather than tuning it
away; its AI coach counted the guard's interventions on planted boards (37 of 72 drafts stopped
before prompt redaction, none of 96 after). [marvin-base](/projects/marvin-base) kept a smaller
translation model after a bake-off, because the larger one paraphrased where bank and legal
documents need literal fidelity. [findserver](/projects/findserver) gives each family of evidence
one vote, so three geolocation databases agreeing count once.
