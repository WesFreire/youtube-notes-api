# Recall Design

**Spec**: `.specs/features/recall/spec.md`
**Status**: Draft
**Reviewed**: review.md

## Architecture Overview

`RecallService.run(videoId, refresh)` requires the model name, reads `DATA_DIR/<video_id>/study_pack.json`, validates the pack, reuses non-empty lists when `recall_model` matches and refresh is false, otherwise requires the key, batches topics, validates coverage, writes cards and quizzes back onto the pack, renders `recall.md`, and drops `study.pdf` when items are replaced.

## Components

### RecallService
- **Location**: `src/recall/recall.service.ts`
- Signature: `run(videoId, refresh)`.
- Depends on `LLM_CLIENT` and reuses the reply parser from notes.
- Require `YOUTUBE_NOTES_MODEL` before a cache hit or model request. Missing model fails with `Set YOUTUBE_NOTES_MODEL to the model name`.
- Cache hit: refresh false, non-empty `flashcards` and `quizzes`, and `recall_model` equals `YOUTUBE_NOTES_MODEL`. Rewrite missing `recall.md`. Skip the key check.
- Cache miss: refresh true, missing or different `recall_model`, or either list empty. Then require `OPENAI_API_KEY`.
- Invalid pack or zero topics fails closed with the CLI message.
- Copy the CLI recall prompt: JSON shape, pack `language_code`, exact topic starts, one card and one quiz per topic, and at least three different choices.
- Batch cost is the JSON length of each topic dump plus 2. Consecutive batches in pack order. A single topic larger than 12000 occupies its own batch.
- Invalid reply: non-JSON, recall-schema failure, RECALL-04/05/06/19 break, or `finish_reason` `length`.
- One retry appends the assistant content and the validation error.
- Provider failures use the same CLI messages as notes.
- After all batches succeed, merge in batch order, sort each list by `start`, and re-run start and coverage checks on the merged lists against the full topic list.
- Failure writes no new recall output.
- `<url>` in failure and warning strings is the stored pack `source_url`.

### Recall Markdown
- **Location**: `src/recall/markdown.ts`
- CLI layout: collapsed title, source link, `## Flashcards` numbered prompts with escaped `\`, `[`, `]`, collapsed whitespace, and `[time](https://youtu.be/<video_id>?t=<int(start)>)`, `## Quiz` numbered stems with the same escape and `A.` choices, `## Answers` with collapsed flashcard answers and quiz `letter. choice — explanation`. Question sections contain no answers. Time uses `m:ss` below one hour and `h:mm:ss` from one hour.

### Publish
- Hold the per-video mutex.
- Refuse when `study_pack.json` bytes differ from the bytes read.
- Write temp pack and `recall.md`, rename into place, restore previous files on failure.
- When items are replaced and `study.pdf` exists, delete the PDF and record `Warning: removed PDF for <video_id>; run youtube-notes export <url> to regenerate`.
- Notes fields stay unchanged: `video_id`, `title`, `source_url`, `language_code`, `summary`, `takeaways`, `topics`, and `model`.

## Must never

| # | Mechanism |
| --- | --- |
| N1 | Validate before publish |
| N2 | Zod quiz schema: non-empty stem, at least 3 choices unique after strip, non-blank choices, valid `correct_index`, non-empty explanation, `start` |
| N5 | Zod flashcard schema: strip-then-non-empty `prompt` and `answer`, plus `start` |
| N3 | Start and coverage checks run on each batch, then again on the merged lists |
| N4 | Publish writes only pack and recall.md, plus PDF deletion |

## Risks & Concerns

> None found beyond LLM risks already listed on study-notes.

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Coverage check | Port CLI `check_batch` | Same product rule |
