---
kind: theme
title: Measurement and evaluation
generated: 2026-09-21
---

A thread that sharpened through 2026 is the refusal to ship a claim without a number behind it — and the willingness to publish the number when it says "no difference".

[Star](/projects/star) is the clearest case, because it was built partly as a course. Every retrieval layer has an eval run against a hand-validated set of 45 questions whose expected answers were found by SQL over the raw text, never by the systems being tested. The results are recorded as they came out. Chunking alone lifted keyword recall@10 from 0.44 to 0.70. Hybrid search could not be separated from semantic search alone, and still ships as the default for its fallback behaviour. Graph expansion made ranked retrieval worse and is off by default. A LoRA fine-tune added no knowledge and was measured, then left unshipped, because it looped inside the copilot's tool calls. New fusion settings were adopted only once they met a rule written down before the measurement.

[gx10-platform](/projects/gx10-platform) applies the same discipline to hardware. Its long-context benchmark roadmap sourced a vendor's headline speed claim back to a different model and precision than advertised. It wrote five hypotheses down with a verdict pre-registered for each, and measured every run twice where one sample would have produced a misleading number. The results changed decisions. Concurrency turned out not to be a multiplier on one engine, and every app shipped at 64k context rather than the 256k it could reach, because no caller sends more than about 51K tokens. A later session falsified an earlier session's claim that the meeting pipeline was deterministic, and the correction went into the benchmark file rather than a footnote.

The pattern repeats at smaller scale. [marvin-base](/projects/marvin-base) accepted FasterPPT's move to new GPUs only after five test decks scored above the old host's baseline. [Capacity Crunch](/projects/sls-2026)'s YODA coach counted its guard's interventions on planted boards (37 of 72 drafts stopped before prompt redaction, none of 96 after), and its game engine asserts a golden score line exactly. [Sovereign Translate](/projects/sovereign-translate) chose between OCR strategies by counting recognition calls rather than guessing.

The common thread is that a measurement is stored with its evidence. When a newer measurement falsifies an older sentence, the sentence gets corrected rather than left as a trap for the next reader.
