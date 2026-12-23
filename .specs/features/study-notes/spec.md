# Study Notes Specification

**Approved**: 2026-12-23 - user: "approve specs"

## Problem Statement

A stored transcript is not study material. This feature turns it into a validated study pack and Markdown notes with topic timestamps, using an OpenAI-compatible model.

## Goals

- [ ] Write `study_pack.json` and `notes.md` from a stored transcript
- [ ] Keep every topic `start` equal to a snippet `start` in its chunk
- [ ] Fail the whole run if any chunk fails

## Out of Scope

| Feature | Reason |
| --- | --- |
| Recall and PDF | Later features |
| REST | `video-jobs` |
| Non-OpenAI-compatible providers | CLI Q2 |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Persist a pack that failed validation | NOTE-12 |
| N2 | Store a topic start that matches no snippet | NOTE-05 |
| N3 | Change `transcript.json` or `metadata.json` | NOTE-14 |
| N4 | Skip a failed chunk and still succeed | NOTE-09 |
| N5 | Store a topic start from a different chunk | NOTE-21 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| OpenAI Node SDK chat completions return `choices[].message.content` and `finish_reason` | doc | https://developers.openai.com/api/reference/typescript |
| SDK retries connection, 408, 409, 429, and 5xx twice by default | doc | same |
| Default SDK timeout is 10 minutes unless `timeout` is set | doc | same |
| Ollama serves OpenAI-compatible `/v1` and ignores the key value | doc | CLI study-notes spec |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Provider | OpenAI-compatible chat completions | Original request preserves CLI behavior; architecture recommended this | y - Q-cli preserve |

**Open questions:** none - all resolved or logged above.

## Answers

- Q-cli preserve: "Preserve the existing CLI's business behavior and data contracts wherever appropriate" - Assumptions provider, NOTE-06, NOTE-15
- Cold review H5: "Resolve every High finding (H1–H9)." - NOTE-07, NOTE-21, NOTE-22, NOTE-23, NOTE-24
- Cold review H6: "Resolve every High finding (H1–H9)." - NOTE-20
- Cold review H7: "Resolve every High finding (H1–H9)." - NOTE-13, NOTE-18, NOTE-26
- Cold design review: "Apply all proposed spec corrections and I will re-approve the specs" - NOTE-03, NOTE-06, NOTE-10, NOTE-13, NOTE-15, NOTE-16, NOTE-18, NOTE-19, NOTE-23, NOTE-24, NOTE-26, NOTE-27, NOTE-28, NOTE-29, NOTE-30
- Spec re-approval: "approve specs" - NOTE-03, NOTE-06, NOTE-10, NOTE-13, NOTE-15, NOTE-16, NOTE-18, NOTE-19, NOTE-23, NOTE-24, NOTE-26, NOTE-27, NOTE-28, NOTE-29, NOTE-30

## User Stories

### P1: Generate study notes ⭐ MVP

**User Story**: As a pipeline stage, I want notes from a saved transcript so recall can run.

**Why P1**: Recall and PDF need a pack.

**Acceptance Criteria**:

1. **NOTE-01** WHEN notes run for a video with valid ingest files THEN the system SHALL read `transcript.json` and `metadata.json`
2. **NOTE-02** WHEN notes succeed THEN the system SHALL write `study_pack.json` and `notes.md` under `DATA_DIR/<video_id>/`
3. **NOTE-03** WHEN notes succeed THEN the pack SHALL hold `video_id`, `title`, and `source_url` from metadata, transcript `language_code`, non-blank `summary`, at least one non-blank takeaway, at least one topic, and `model`. Each topic SHALL hold non-blank `title` and `explanation`, `start >= 0`, `subtopics` with non-blank `title` and `explanation`, `definitions` with non-blank `term` and `definition`, and non-blank `key_concepts` and `examples`. A notes write SHALL store empty `flashcards` and `quizzes`. Non-blank means strip then non-empty
4. **NOTE-04** WHEN notes succeed THEN topics SHALL be stored in ascending `start` order
5. **NOTE-05** The system SHALL accept a topic `start` only when it equals a snippet `start` in the transcript
6. **NOTE-06** WHEN the system asks the model for notes THEN the request SHALL instruct the transcript `language_code`. The topics request SHALL ask for JSON of shape `{"topics": [{"title": str, "start": number, "explanation": str, "subtopics": [{"title": str, "explanation": str}], "definitions": [{"term": str, "definition": str}], "key_concepts": [str], "examples": [str]}]}`, SHALL list each snippet as `[start] text`, and SHALL require each topic `start` to be copied from a bracketed value. The summary request SHALL ask for JSON of shape `{"summary": str, "takeaways": [str]}` from `{title, explanation}` items
7. **NOTE-07** WHEN notes succeed THEN `notes.md` SHALL follow the CLI Markdown layout, time format, escaped topic titles, and `youtu.be` links
8. **NOTE-08** WHERE transcript text exceeds 6000 characters THEN the system SHALL chunk snippets, cover every snippet once, and merge topics
9. **NOTE-09** IF any chunk fails after its validation retry THEN the system SHALL fail and SHALL write no new pack or notes Markdown
10. **NOTE-10** IF a model reply is invalid THEN the system SHALL send one retry that includes the validation error. A reply is invalid when `finish_reason` is `length`, the body is not JSON, the body fails the reply schema, a NOTE-05 or NOTE-21 start check fails, or NOTE-22 finds zero topics
11. **NOTE-11** IF the retry is also invalid THEN the system SHALL fail with `The model returned invalid study notes for video <video_id>`
12. **NOTE-12** IF generation fails THEN the system SHALL write no pack that failed validation
13. **NOTE-13** IF `transcript.json` is missing THEN the system SHALL fail with `No transcript found for video <video_id>; run youtube-notes ingest <url> first` and SHALL make no model request
14. **NOTE-14** The system SHALL leave `transcript.json` and `metadata.json` byte-for-byte unchanged
15. **NOTE-15** IF `YOUTUBE_NOTES_MODEL` is unset, empty, or whitespace-only THEN the system SHALL fail with `Set YOUTUBE_NOTES_MODEL to the model name` before a cache hit or a model request
16. **NOTE-16** IF a cache miss needs generation and `OPENAI_API_KEY` is unset, empty, or whitespace-only THEN the system SHALL fail with `Set OPENAI_API_KEY (any value for local servers such as Ollama)`
17. **NOTE-17** WHEN a valid pack matches model and language and refresh is false THEN the system SHALL reuse it, rewrite missing `notes.md`, and SHALL make no model request
18. **NOTE-18** WHEN notes refresh replaces a pack that held recall or PDF THEN the system SHALL write empty `flashcards` and `quizzes`, SHALL delete `recall.md` when it existed, SHALL drop those artifacts, and SHALL record `Warning: removed recall items for <video_id>; run youtube-notes recall <url> to regenerate` when recall items were removed and `Warning: removed PDF for <video_id>; run youtube-notes export <url> to regenerate` when `study.pdf` was removed
19. **NOTE-19** IF the provider fails THEN the system SHALL fail with the matching CLI provider message and SHALL write no new pack: `The model provider rejected the API key` for 401; `Could not reach the model provider` for connection failure; `The model provider timed out` for timeout; `The model provider rate-limited the request` for 429 after SDK retries; `The model provider returned an error: <provider message>` for any other API error. Provider message extraction SHALL use error body `message`, including a body that wraps the error object in a list; else body text; else SDK text
20. **NOTE-20** IF the stored pack is invalid or has zero topics and refresh is false THEN the system SHALL fail with `Study notes for video <video_id> are invalid; run youtube-notes notes <url> --refresh` and SHALL NOT regenerate
21. **NOTE-21** WHEN a chunk is summarized into topics THEN the system SHALL accept a topic `start` only when it equals a snippet `start` in that chunk
22. **NOTE-22** IF a chunk reply contains zero topics THEN the system SHALL treat the reply as invalid
23. **NOTE-23** WHEN notes summarize topics THEN the system SHALL batch summary items at 12000 JSON characters, with each item costing the UTF-8 JSON dump length plus 2 and the 12000 limit applied to the running sum, keep at least two items in a batch before splitting, and SHALL re-summarize partial summaries until one summary remains
24. **NOTE-24** WHEN notes succeed THEN `notes.md` SHALL contain `# <title>`, `[<source_url>](<source_url>)`, `## Summary`, `## Key Takeaways` as `-` items, and one `##` section per topic titled with the topic title after escaping `\`, `[`, and `]`, followed by `[<time>](https://youtu.be/<video_id>?t=<seconds>)`, then the explanation, each `###` subtopic, `**Definitions**` with `- **term**: definition`, `**Key concepts**`, and `**Examples**` when those fields exist; time SHALL use `m:ss` below one hour and `h:mm:ss` from one hour, with seconds equal to `int(start)` truncated toward zero; title, takeaways, subtopic titles, definitions, key concepts, and examples SHALL collapse internal whitespace; summary, topic explanation, and subtopic explanation SHALL stay as stored
25. **NOTE-25** IF a valid pack `language_code` differs from the transcript `language_code` and refresh is false THEN the system SHALL treat the run as a cache miss and regenerate
26. **NOTE-26** IF `metadata.json` is missing or invalid, stored ingest files fail the ING-22 document check, or the transcript has zero snippets THEN the system SHALL fail with `Stored files for video <video_id> are invalid; run youtube-notes ingest <url> --force` and SHALL make no model request
27. **NOTE-27** IF a valid pack `model` is missing or differs from `YOUTUBE_NOTES_MODEL` and refresh is false THEN the system SHALL treat the run as a cache miss and regenerate
28. **NOTE-28** IF notes fails after writing starts THEN the system SHALL leave no new pack or Markdown and SHALL leave any previous `study_pack.json` and `notes.md` byte-for-byte unchanged
29. **NOTE-29** IF `transcript.json` bytes at publish differ from the bytes read at start THEN the system SHALL fail with `Note generation failed` and SHALL write no new pack or Markdown
30. **NOTE-30** WHEN notes send a chat completion THEN the system SHALL use `OPENAI_BASE_URL` when that value is set, otherwise the OpenAI default host

**Independent Test**: Seed ingest files, run notes with a fake LLM, confirm topic starts and Markdown headings.

---

## Sources

- `.specs/backend/analysis.md` sections 2.2, 5, 6
- CLI study-notes and reliability specs
- `.specs/backend/cold-review.md` H5, H6, H7
