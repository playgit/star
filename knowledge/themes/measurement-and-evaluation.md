---
kind: theme
title: Measurement and evaluation
generated: 2026-12-23
---

A thread that sharpened through 2026 is the refusal to ship a claim without a number behind it, and
the willingness to publish the number when it says "no difference" or "not yet".

[Star](/projects/star) is the clearest case, because it was built partly as a course. Every
retrieval layer is scored on a hand-validated set of questions whose answers were found by SQL,
never by the systems under test. Hybrid search about doubled the recall of the original keyword
search but was not measurably better than semantic search alone, equal-weight graph fusion made
ranking worse and stays off by default, and a LoRA fine-tune added no knowledge and stays unshipped.

December's translation decision in [wanda-gpu-2](/projects/wanda-gpu-2) applied the same discipline
to production. Test sets, prompts and pass marks were frozen before any candidate was scored, stored
scores were reproduced before they were reused, and segments where a candidate fell well short were
read one by one. Two candidates were ruled out for leaving Cyrillic in English text. The chosen one
missed the old model's bar by 0.01 on one bound, and the report says that this moves with the random
seed. In August, [marvin-base](/projects/marvin-base) had kept the old model on an earlier bake-off,
93.96 against 87.88.

[Compass](/projects/gods-eye) learnt how noisy its own trials were: two runs of one configuration
differed by about seven answers, more than the change being tested, so a trial's count is now
labelled one draw. Its checkpoint reading, 56 of 87 sessions against a 70% target, is recorded as
short.

Some things can only be settled by running them. In [RISE Interactive](/projects/RISE-interactive),
an SQL statement judged safe on paper failed 19 of 25 races on a real Postgres; the fixed one failed
none of 300. [SLS 2026](/projects/sls-2026) tuned its game with a seeded simulator over 69,600 games
and recorded an unwelcome result rather than tuning it away. On the [gx10](/projects/gx10), a loose
check passed a page that a model had flattened to one line; under a strict one the model failed all
six edits.

Rebuilds are measured against what they replace. The [Campaign briefing
tool](/projects/campaign-brief) compared every engine result with its prototype's recordings byte
for byte, and kept the recordings when the prototype was deleted. And a green gate is treated as a
floor: after [Clarity](/projects/action-tracker)'s side panel passed all 128 of its end-to-end
tests, a review and a walk by hand still found 26 defects.
