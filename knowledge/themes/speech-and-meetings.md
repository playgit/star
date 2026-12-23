---
kind: theme
title: Speech and meetings
generated: 2026-12-23
---

Meeting capture is the portfolio's longest-running application thread, and the one where the
architecture visibly matured through splitting.

It starts with [Parakeet Whisper-Compatible API](/projects/parakeet-diarized), a drop-in replacement
for OpenAI's Whisper API built on NVIDIA's Parakeet-TDT, with word- and segment-level timestamps and
optional speaker diarization. It is the GPU engine the rest of the stack submits work to.

[TransMeet](/projects/transmeet) began as the whole product: a Chrome extension recording tab and
microphone audio from on-prem web meetings. The decisive move was narrowing it. Everything except
record-and-upload went to [transmeet-server](/projects/transmeet-server), which runs transcription
and diarization, serves a page where the user names the speakers and generates an LLM summary, sends
the link by Mattermost DM and purges meetings after seven days. In September pasted transcripts from
Teams, Zoom, Google Meet, Otter and Fathom became a second way in.

[gx10-meet](/projects/gx10-meet) is the thread's second generation, rebuilt for the gx10 box with
diarized transcription, a 27B summariser and a live streaming transcript. On the main GPU platform,
[marvin-base](/projects/marvin-base) keeps meeting summaries at the front of the model queue, and in
October, when an older meeting platform was retired, transcription dropped to one worker and gave
its memory to a second copy of the 27B model.

[Compass](/projects/gods-eye) arrived at the same need from the management side. A dry run of a
weekly meeting found that the pain was memory, not numbers, so its rollout became capture-first,
with recordings from 26 October. Its Vitals harness fetches meetings from the conferencing tool,
turns the transcripts into items matched against the team's wiki, and posts draft action lists back
there. In December it became a local web app: on 15 December one weekly run took 67 minutes, fetched
13 meetings and posted 101 rows to five group pages. The owners' comments on those drafts are now
what improves them.

Speech reached the facilitation work too. [SLS 2026](/projects/sls-2026)'s AI coach takes
push-to-talk questions and speaks its answers, and the summit's cross-day synthesis was built from
the plenary transcripts.

The through-line is that transcription quality was never the hard part. The hard parts were audio
capture inside a managed browser, keeping a GPU engine fed, deciding who may read a transcript once
it exists, and turning what was said into a record people trust and act on.
