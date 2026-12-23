# Recall Specification

**Approved**: 2026-12-23 - user: "approve specs"

## Problem Statement

Notes do not force recall. This feature adds flashcards and quizzes to the study pack and writes Markdown with questions first and answers later.

## Goals

- [ ] Every topic gets at least one flashcard and one quiz item
- [ ] Every item `start` equals a topic `start`
- [ ] Question sections contain no answers

## Out of Scope

| Feature | Reason |
| --- | --- |
| PDF and REST | Later features |
| Spaced repetition UI | CLI out of scope |
| Generating from the raw transcript | CLI Q3 |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Persist recall output that failed validation | RECALL-10 |
| N2 | Store a quiz with fewer than 3 unique choices or a bad index | RECALL-04 |
| N3 | Store a timestamp that matches no topic start | RECALL-05 |
| N4 | Change transcript, metadata, or notes Markdown | RECALL-12 |
| N5 | Store a flashcard with a blank prompt or answer | RECALL-19 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| Same OpenAI-compatible chat completions contract as notes | doc | study-notes spec External behavior |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Source | Saved study pack, not the transcript | Original request preserves CLI behavior | y - Q-cli preserve |

**Open questions:** none - all resolved or logged above.

## Answers

- Q-cli preserve: "Preserve the existing CLI's business behavior and data contracts wherever appropriate" - Assumptions source, RECALL-01, RECALL-06
- Cold review H6: "Resolve every High finding (H1–H9)." - RECALL-11, RECALL-19, RECALL-20
- Cold review H7: "Resolve every High finding (H1–H9)." - RECALL-14
- Cold design review: "Apply all proposed spec corrections and I will re-approve the specs" - RECALL-01, RECALL-03, RECALL-04, RECALL-08, RECALL-09, RECALL-11, RECALL-14, RECALL-15, RECALL-19, RECALL-21, RECALL-22, RECALL-23, RECALL-24, RECALL-25, RECALL-26
- Spec re-approval: "approve specs" - RECALL-01, RECALL-03, RECALL-04, RECALL-08, RECALL-09, RECALL-11, RECALL-14, RECALL-15, RECALL-19, RECALL-21, RECALL-22, RECALL-23, RECALL-24, RECALL-25, RECALL-26

## User Stories

### P1: Generate flashcards and quizzes ⭐ MVP

**User Story**: As a pipeline stage, I want recall items on the pack so the PDF can include practice questions.

**Why P1**: Export requires non-empty flashcards and quizzes.

**Acceptance Criteria**:

1. **RECALL-01** WHEN recall runs THEN the system SHALL read `study_pack.json` from `DATA_DIR/<video_id>/`
2. **RECALL-02** WHEN recall succeeds THEN the system SHALL write the pack and `recall.md`
3. **RECALL-03** WHEN recall succeeds THEN `video_id`, `title`, `source_url`, `language_code`, `summary`, `takeaways`, `topics`, and `model` SHALL stay unchanged and `flashcards` and `quizzes` SHALL be non-empty
4. **RECALL-04** The system SHALL accept a quiz item only with a non-empty stem, at least three choices unique after stripping whitespace, non-blank choices, `correct_index` an integer from 0 through `choices.length - 1`, a non-empty explanation, and a `start`
5. **RECALL-05** The system SHALL accept a card or quiz `start` only when it equals a topic `start`
6. **RECALL-06** WHEN recall succeeds THEN every topic SHALL have at least one flashcard and one quiz item with that topic `start`
7. **RECALL-07** WHEN recall succeeds THEN cards and quizzes SHALL be stored in ascending `start` order
8. **RECALL-08** WHEN recall succeeds THEN `recall.md` SHALL contain the collapsed title, the source link, `## Flashcards` with numbered prompts, escaped `\`, `[`, and `]`, collapsed whitespace, and `[time](https://youtu.be/<video_id>?t=<int(start)>)`, `## Quiz` with numbered stems and `A.` choices, and `## Answers` with flashcard answers and quiz `letter. choice — explanation`. Question sections SHALL contain no answers. Time SHALL use `m:ss` below one hour and `h:mm:ss` from one hour
9. **RECALL-09** IF a model reply is invalid THEN the system SHALL retry once with the validation error. A reply is invalid when it is not JSON, fails the recall schema, breaks RECALL-04, RECALL-05, RECALL-06, or RECALL-19, or has `finish_reason` `length`
10. **RECALL-10** IF the retry is invalid THEN the system SHALL fail with `The model returned invalid recall items for video <video_id>` and SHALL write no new recall output
11. **RECALL-11** IF the pack is missing THEN the system SHALL fail with `No study notes found for video <video_id>; run youtube-notes notes <url> first` and SHALL make no model request. `<url>` in RECALL-11, RECALL-14, and RECALL-20 SHALL be the stored pack `source_url`
12. **RECALL-12** The system SHALL leave `transcript.json`, `metadata.json`, and `notes.md` byte-for-byte unchanged
13. **RECALL-13** WHEN a pack has non-empty recall lists and matching `recall_model` and refresh is false THEN the system SHALL reuse it, rewrite missing `recall.md`, and SHALL make no model request
14. **RECALL-14** WHEN recall replaces items and `study.pdf` exists THEN the system SHALL remove the PDF and SHALL record `Warning: removed PDF for <video_id>; run youtube-notes export <url> to regenerate`
15. **RECALL-15** WHERE topic JSON exceeds 12000 characters THEN the system SHALL batch topics, with each topic costing the JSON length of that topic dump plus 2, consecutive batches in pack order, every topic once, a single topic larger than 12000 as its own batch, and merge items
16. **RECALL-16** IF any batch fails after retry THEN the system SHALL fail and SHALL write no new recall output
17. **RECALL-17** WHEN the system asks the model for recall THEN the request SHALL instruct the pack `language_code`
18. **RECALL-18** The system SHALL store `recall_model` as the model used for that run
19. **RECALL-19** The system SHALL accept a flashcard only with a strip-then-non-empty `prompt`, a strip-then-non-empty `answer`, and a `start`
20. **RECALL-20** IF the stored pack is invalid or has zero topics THEN the system SHALL fail with `Study notes for video <video_id> are invalid; run youtube-notes notes <url> --refresh` and SHALL make no model request
21. **RECALL-21** IF `recall_model` is missing or differs from `YOUTUBE_NOTES_MODEL`, or one recall list is empty, and refresh is false THEN the system SHALL treat the run as a cache miss and regenerate
22. **RECALL-22** IF writing the pack or `recall.md` fails THEN the system SHALL leave the previous `study_pack.json` and `recall.md` byte-for-byte unchanged
23. **RECALL-23** IF `YOUTUBE_NOTES_MODEL` is unset, empty, or whitespace-only THEN the system SHALL fail with `Set YOUTUBE_NOTES_MODEL to the model name` before a cache hit or a model request
24. **RECALL-24** IF a cache miss needs generation and `OPENAI_API_KEY` is unset, empty, or whitespace-only THEN the system SHALL fail with `Set OPENAI_API_KEY (any value for local servers such as Ollama)`. A cache hit SHALL skip the key check
25. **RECALL-25** IF the provider fails THEN the system SHALL fail with the NOTE-19 CLI provider messages and SHALL write no new recall output
26. **RECALL-26** WHEN refresh is true THEN the system SHALL regenerate recall items even if the cache keys match

**Independent Test**: Seed a pack, run recall with a fake LLM, confirm coverage and Markdown answer separation.

---

## Sources

- `.specs/backend/analysis.md` sections 2.3, 6
- CLI recall spec
- `.specs/backend/cold-review.md` H6, H7
