# Study Notes Design

**Spec**: `.specs/features/study-notes/spec.md`
**Status**: Draft
**Reviewed**: review.md

## Architecture Overview

`NotesService.run(videoId, sourceUrl, refresh)` requires the model name, reads ingest files under the video mutex, fails closed on an invalid pack when refresh is false, reuses a matching pack and rewrites missing Markdown without a key, otherwise requires the key and generates. Transcript bytes are compared at publish time. Publish writes pack and Markdown through temp files and restores the previous pair on failure.

```mermaid
sequenceDiagram
  participant N as NotesService
  participant L as LlmClient
  participant S as ArtifactStore
  N->>N: require model
  N->>S: read and validate ingest files
  alt cache hit
    N->>S: rewrite missing notes.md
  else generate
    loop chunks
      N->>L: topics
    end
    N->>L: summary
    N->>S: publish pack and markdown
  end
```

## Components

### LlmClient / OpenAI adapter
- **Location**: `src/llm/`
- Injection token: `LLM_CLIENT`.
- Signature: `complete(messages) -> { content, finish_reason }`.
- Timeout 300s, maxRetries 2.
- `baseURL` is `OPENAI_BASE_URL` when set, otherwise the OpenAI default.
- Missing `choices` or missing content becomes `content: ""`.
- Map 401 to `The model provider rejected the API key`.
- Map connection failure to `Could not reach the model provider`.
- Map timeout to `The model provider timed out`.
- Map 429 after SDK retries to `The model provider rate-limited the request`.
- Map any other API error to `The model provider returned an error: <provider message>`.
- Provider message extraction: error body `message`, including a body that wraps the error object in a list; else body text; else SDK text.
- Undici headers and body timeouts are at least 300000 ms.
- `NotesService` depends on `LLM_CLIENT`, not the concrete adapter.

### NotesService
- **Location**: `src/notes/notes.service.ts`
- Signature: `run(videoId, sourceUrl, refresh)`.
- Run order: require model; read and validate ingest files; fail invalid packs when refresh is false; reuse a matching pack and rewrite missing Markdown without a key; otherwise require the key and generate.
- Missing `transcript.json` uses NOTE-13. Missing or invalid `metadata.json` uses NOTE-26.
- Chunk 6000: cost `len(text)+1`; a single longer snippet occupies its own chunk.
- Each chunk must yield at least one topic whose `start` is in that chunk.
- Summary batch cost is the UTF-8 JSON dump length of each item plus 2. Limit 12000 on the running sum. Keep at least two items before splitting. Re-summarize partials until one remains.
- Invalid reply: `finish_reason` `length`, not JSON, schema failure, start failure, or zero topics.
- One validation retry appends the assistant content and `Your reply was invalid: <error>. Reply again with only the corrected JSON.`
- Cache miss when pack `model` is missing or differs, or pack `language_code` differs.
- Success returns NOTE-18 warnings when recall or PDF was removed.
- Failure messages are the NOTE-11, NOTE-13, NOTE-15, NOTE-16, NOTE-19, NOTE-20, and NOTE-26 strings.

### Notes Markdown
- **Location**: `src/notes/markdown.ts`
- Layout follows CLI `render_markdown`: collapse title, takeaways, subtopic titles, definitions, key concepts, and examples; leave summary and explanations as stored; escape topic titles; truncated `int(start)` seconds.

### Publish
- Hold the per-video mutex.
- At publish, if transcript bytes differ from the bytes read at start, fail with `Note generation failed` and write no new pack or Markdown.
- Write pack and Markdown to temp files, fsync, rename into place.
- On failure, restore the previous pair and delete temp files.
- On notes publish, write empty `flashcards` and `quizzes`, delete `recall.md` and `study.pdf` when present, and return the two NOTE-18 warnings.

## Must never

| # | Mechanism |
| --- | --- |
| N1 | Zod schemas run before publish. Chunk topics: at least one topic; each topic has non-blank `title` and `explanation`, `start >= 0`, subtopics with non-blank `title` and `explanation`, definitions with non-blank `term` and `definition`, and non-blank `key_concepts` and `examples`. Pack summary: non-blank `summary` and at least one non-blank takeaway. Stored pack: `video_id`, `title`, `source_url`, `language_code`, those summary and topic rules, `model`, and empty `flashcards` and `quizzes` on a notes write. Non-blank means strip then non-empty. |
| N2 | `checkStarts` against the transcript snippets |
| N5 | `checkStarts` against that chunk's snippets; empty chunk topics fail |
| N3 | Notes store never writes ingest filenames |
| N4 | Any chunk throw aborts before publish |

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Undici timeout shorter than 300s | LLM adapter | False timeouts | Set headers and body timeouts to at least 300000 ms |

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Reply parse | Reject `finish_reason` `length`, then strip fences, JSON.parse, Zod | CLI parse_reply |
