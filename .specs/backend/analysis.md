# CLI analysis

Reference implementation: `youtube-notes/` (read-only). This document records verified behavior of the current Python CLI so the NestJS backend can preserve business rules without copying Python-specific implementation.

Evidence labels used throughout:

- **Verified**: observed in source, tests, or both.
- **Implementation detail**: how the CLI does it today; the backend may redesign this.
- **Assumption**: not settled by code; recorded in `risks.md`.
- **Unresolved**: needs a spike or a user decision; recorded in `risks.md`.

---

## 1. Project structure and module responsibilities

**Verified.** Package `youtube_notes` under `src/youtube_notes/`. Entry point: `youtube-notes = youtube_notes.cli:main`. Python `>=3.12`. Dependencies: `fpdf2`, `openai`, `pydantic`, `pypdf`, `python-dotenv`, `typer`, `youtube-transcript-api>=1.2,<2`. Tests: pytest.

| Module | Responsibility |
| --- | --- |
| `cli.py` | Typer app. Four commands: `ingest`, `notes`, `recall`, `export`. Loads config, maps service results to stdout/stderr and exit code. |
| `config.py` | Reads `youtube-notes.toml`, `.env`, and process env. Resolves output root, language, model, API key. |
| `ingest/urls.py` | Parse a YouTube video URL into an 11-character id. |
| `ingest/captions.py` | Caption port and `youtube-transcript-api` adapter. Timeout 30s. Retry timeout/connection, 3 attempts. |
| `ingest/metadata.py` | oEmbed port and adapter. Timeout 10s. Any failure returns `None`. |
| `ingest/models.py` | `CaptionTrack`, `Snippet`, `FetchedCaptions`, `TranscriptDocument`, `VideoMetadata`, `MetadataDocument`. |
| `ingest/service.py` | Track selection, cache, ingest orchestration, error messages. |
| `ingest/store.py` | Per-video directory, `fcntl` lock, atomic directory replace. |
| `notes/chunks.py` | Split snippets into chunks of at most 6000 characters. |
| `notes/prompts.py` | Topics and summary prompts, JSON parse, one validation retry. |
| `notes/llm.py` | OpenAI-compatible chat completions client. Timeout 300s. |
| `notes/settings.py` | `.env` merge for three model variables. |
| `notes/models.py` | Study pack, topics, flashcards, quizzes. |
| `notes/markdown.py` | Render `notes.md`. |
| `notes/service.py` | Notes generation, cache, chunk/merge, summary staging. |
| `notes/store.py` | Publish `study_pack.json` and `notes.md`; drop recall and PDF. |
| `recall/batches.py` | Batch topics at 12000 JSON characters. |
| `recall/prompts.py` | Recall prompt and coverage checks. |
| `recall/markdown.py` | Render `recall.md` with questions first, answers later. |
| `recall/service.py` | Recall generation and cache. |
| `recall/store.py` | Publish updated pack and `recall.md`; drop PDF. |
| `export/pdf.py` | A4 PDF with DejaVu plus Noto SC/KR/Emoji fallbacks. |
| `export/service.py` | PDF export, cache, readability check. |
| `export/store.py` | Publish `study.pdf`. |
| `export/fonts/` | Bundled TTF files and licenses. |

There is no README in the CLI repo. Behavior lives in code, tests, and `.specs/features/*/spec.md`.

---

## 2. CLI commands and execution flows

Every command calls `_require_config()` first. Invalid `youtube-notes.toml` prints `Invalid config: youtube-notes.toml` and exits 1 with no YouTube or LLM call. `--force` and `--refresh` are the same boolean: `force or refresh`.

### 2.1 `youtube-notes ingest <url> [--language CODE] [--force] [--refresh]`

**Verified** (`cli.py`, `ingest/service.py`, `tests/test_cli.py`, `tests/test_ingest.py`).

1. Load config. Language is `--language` if present, else toml `language`, else default selection.
2. Parse URL. Failure: `Invalid YouTube video URL`.
3. If the video directory exists and neither refresh flag is set:
   - Valid `transcript.json` and `metadata.json`, and requested language is absent or matches stored `language_code`: cache hit. Print `<output_root>/<video_id>`. Warn if captions are auto-generated. Exit 0. No YouTube call.
   - Files missing or invalid: exit 1, `Stored files for video <id> are invalid; run youtube-notes ingest <url> --refresh`. No YouTube call.
   - Requested language differs from stored `language_code`: cache miss, fetch that language, replace the directory.
4. List tracks, select one, fetch it. Map caption errors to the messages in section 10.
5. Empty snippets: `No transcript available for video <id>`.
6. Fetched `video_id` must equal the parsed id; otherwise `Ingest failed`.
7. Fetch oEmbed. On failure, title and channel become the video id and a metadata warning is recorded. Ingest still succeeds.
8. Write `transcript.json` and `metadata.json` under `<output_root>/<video_id>/` via temp directory, backup, rename.
9. If the replaced directory held notes, recall, or PDF, warn `Warning: removed study notes for <id>; run youtube-notes notes <url> to regenerate`.
10. Print the directory path. Warnings go to stderr. Exit 0.

### 2.2 `youtube-notes notes <url> [--force] [--refresh]`

**Verified** (`notes/service.py`, `tests/test_notes.py`, `tests/test_cli.py`).

1. Parse URL. Require `YOUTUBE_NOTES_MODEL` before cache comparison.
2. Read `transcript.json` and `metadata.json` under the per-video lock. Missing transcript: `No transcript found for video <id>; run youtube-notes ingest <url> first`. Invalid files or zero snippets: `Stored files for video <id> are invalid; run youtube-notes ingest <url> --force`.
3. If `study_pack.json` exists and no refresh flag:
   - Invalid pack or zero topics: `Study notes for video <id> are invalid; run youtube-notes notes <url> --refresh`. Do not regenerate.
   - Valid pack whose `model` equals the current model and whose `language_code` equals the transcript: cache hit. Rewrite missing `notes.md` from the pack. Print notes path. No LLM call. API key not required.
   - Missing `model`, different `model`, or pack language different from transcript: cache miss, regenerate.
4. Cache miss requires `OPENAI_API_KEY`.
5. Chunk snippets, ask the model for topics per chunk, require each topic `start` to equal a snippet `start` in that chunk, merge, sort by `start`.
6. Summarize topics in staged batches. Store `model`.
7. Publish `study_pack.json` and `notes.md`. Drop recall items, `recall.md`, and `study.pdf` when they existed, with the matching warnings.
8. Print `<output_root>/<video_id>/notes.md`.

### 2.3 `youtube-notes recall <url> [--force] [--refresh]`

**Verified** (`recall/service.py`, `tests/test_recall.py`).

1. Parse URL. Read `study_pack.json`. Missing: `No study notes found for video <id>; run youtube-notes notes <url> first`. Invalid or zero topics: `Study notes for video <id> are invalid; run youtube-notes notes <url> --refresh`.
2. Require model. Cache hit when `flashcards` and `quizzes` are both non-empty and `recall_model` equals the current model. Rewrite missing `recall.md`. No LLM call. API key not required.
3. Otherwise regenerate. Partial recall (one list empty, or `recall.md` without matching lists) is a cache miss.
4. Batch topics, ask for flashcards and quizzes, require every item `start` to equal a topic `start`, require at least one flashcard and one quiz per topic, merge, sort by `start`, store `recall_model`.
5. Publish pack and `recall.md`. Drop `study.pdf` with a warning if it existed.
6. Print `<output_root>/<video_id>/recall.md`.

### 2.4 `youtube-notes export <url> [--force] [--refresh]`

**Verified** (`export/service.py`, `tests/test_export.py`).

1. Parse URL.
2. If `study.pdf` exists and no refresh flag: print the PDF path, leave the file unchanged, make no model request. The pack is not re-read on this cache hit.
3. Otherwise read `study_pack.json`. Missing pack, invalid pack, or empty `flashcards` or `quizzes`: fail with the messages in section 10.
4. Render A4 PDF. Require `%PDF` prefix, at least one page, and extractable text containing the pack title (whitespace-normalized).
5. Publish `study.pdf` only if pack bytes are unchanged since the read.
6. Print `<output_root>/<video_id>/study.pdf`. Markdown files are neither required nor rewritten.

There is no combined pipeline command. A student runs the four commands in order.

---

## 3. Business rules and core logic

**Verified.**

- One video per run. Playlists, channels, bare 11-character ids, non-YouTube hosts, and URLs without a valid id are rejected.
- Supported URL shapes: `http`/`https` only; hosts `youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`; paths `/watch?v=`, `/shorts/`, `/embed/`, `/live/`. `source_url` is stored as the user passed it, including query strings.
- Default language: prefer `en`; else the first listed code starting with `en-`; else the first listed track. `--language CODE` requires an exact `language_code` match.
- When both a manual and a generated track exist for the selected language, store the manual track.
- Auto-generated captions succeed and print `Warning: captions for <id> are auto-generated`, including on cache hits.
- Notes language equals transcript `language_code`. Recall language equals pack `language_code`. No translation.
- Topic `start` must equal a snippet `start`. Flashcard and quiz `start` must equal a topic `start`.
- Every topic needs at least one flashcard and one quiz item.
- Quiz: at least three unique non-blank choices; `correct_index` in range.
- Long lectures: every chunk or batch must succeed, or the run writes nothing new.
- Cache keys: ingest = video id + language; notes = video + language + `model`; recall = video + `recall_model` + non-empty lists; export = PDF file exists.
- Downstream artifacts are invalidated when an upstream step replaces its output.
- Failed refresh leaves previous files unchanged.

---

## 4. YouTube transcript extraction and metadata

**Verified.**

Caption adapter (`YoutubeCaptionClient`):

- `YouTubeTranscriptApi(http_client=TimeoutSession)` with 30s timeout on every request.
- `list(video_id)` maps to `CaptionTrack(language, language_code, is_generated)`.
- `fetch_track` lists again, selects the track matching `language_code` and `is_generated`, then `fetch()`.
- Snippets store `text`, `start`, `duration`.
- Library errors map as: `TranscriptsDisabled`, `AgeRestricted`, `NoTranscriptFound` → `NoTranscript`, `RequestBlocked` (and `IpBlocked` via the same blocked path in tests), `VideoUnavailable` and `InvalidVideoId` → `VideoUnavailable`.
- Timeout and connection errors retry up to 3 attempts. Blocked, age-restricted, missing, disabled, and unavailable are not retried.
- After three timeout/connection failures the CLI prints `Ingest failed`.

Metadata adapter (`YoutubeOEmbedClient`):

- `GET https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<id>&format=json`, timeout 10s.
- Uses `title` and `author_name`. Any exception returns `None`. No retry.

**Implementation detail.** Caption fetch uses the unofficial YouTube caption API through `youtube-transcript-api`. Cookie login and proxies are out of scope in the CLI specs.

**Unresolved.** A TypeScript caption library must be spiked against the same public video before ingest implementation. See `risks.md`.

---

## 5. LLM integration, prompts, models, and response validation

**Verified.**

- Provider: any OpenAI-compatible Chat Completions API. `OPENAI_BASE_URL` optional; OpenAI default otherwise. Key: `OPENAI_API_KEY`. Model: `YOUTUBE_NOTES_MODEL`, else toml `model`.
- Local servers such as Ollama accept any non-empty key.
- Request timeout: 300 seconds. The Python SDK default retries (connection, 408, 409, 429, 5xx, twice) are kept. No extra LLM retry beyond that and one validation retry.
- Reply handling: `finish_reason == "length"` is invalid. Strip a surrounding markdown fence. `json.loads`. Pydantic validate. Domain checks (snippet starts, topic coverage).
- One retry appends the assistant reply and `Your reply was invalid: <error>. Reply again with only the corrected JSON.`
- Providers are not assumed to support JSON schema `response_format`. Validation is local.

Topics system prompt instructs JSON shape and `Write every field in the language with code \`<language_code>\``. User prompt lists `[start] text` lines and requires each topic `start` to be copied from a bracketed value.

Summary prompt asks for `summary` and `takeaways` from `{title, explanation}` items.

Recall prompt asks for flashcards and quizzes, exact topic starts, at least one of each per topic, and at least three different choices.

Error messages:

| Condition | Message |
| --- | --- |
| Missing model | `Set YOUTUBE_NOTES_MODEL to the model name` |
| Missing key | `Set OPENAI_API_KEY (any value for local servers such as Ollama)` |
| 401 | `The model provider rejected the API key` |
| Connection | `Could not reach the model provider` |
| Timeout | `The model provider timed out` |
| 429 after SDK retries | `The model provider rate-limited the request` |
| Other API error | `The model provider returned an error: <provider message>` |

Provider message extraction: error body `message`, including a body that wraps the error object in a list; else body text; else SDK text.

---

## 6. Notes and recall generation

**Verified.**

Notes:

- Chunk limit 6000: cost is `len(snippet.text) + 1`. A chunk is closed before a snippet that would exceed the limit, except a single snippet longer than the limit occupies its own chunk.
- Each chunk must yield at least one topic (`ChunkNotes.topics` min length 1). Topic starts must belong to that chunk (NOTE-11).
- Topics from all chunks are concatenated, then sorted by `start`.
- Summary limit 12000. `batch_items` keeps at least two items in a batch before splitting. If more than one partial summary remains, partials are summarized again until one remains.
- Successful pack stores `video_id`, `title`, `source_url` from metadata; `language_code` from transcript; `summary`; `takeaways`; `topics`; `model`. `flashcards` and `quizzes` default to empty. `recall_model` is unset.

Recall:

- Batch limit 12000 JSON characters of each topic dump plus 2. A topic larger than the limit occupies its own batch.
- After merging batches, `check_batch` runs again on the merged lists.
- Notes fields on the pack stay unchanged. Only `flashcards`, `quizzes`, and `recall_model` are written.

Markdown (`notes.md`):

```
# <title>

[<source_url>](<source_url>)

## Summary

<summary>

## Key Takeaways

- <takeaway>

## <topic title> [<time>](https://youtu.be/<video_id>?t=<seconds>)

<explanation>
### <subtopic>
...
**Definitions**
- **term**: definition
**Key concepts**
- ...
**Examples**
- ...
```

Time format: `m:ss` below one hour, `h:mm:ss` from one hour. Seconds are `int(start)` (truncated toward zero). Topic titles escape `\`, `[`, `]`. Other fields collapse internal whitespace.

`recall.md`: title, source link, `## Flashcards` numbered prompts with time links, `## Quiz` numbered stems with `A.` choices, `## Answers` with flashcard answers and quiz `letter. choice — explanation`. Question sections contain no answers.

---

## 7. Markdown and PDF export

**Verified.** Markdown is produced as a side effect of notes and recall, and rewritten on a cache hit if the Markdown file is missing.

PDF (`render_pdf`):

- A4 portrait, 18 mm margins, auto page break.
- Fonts: DejaVu Sans regular/bold; fallbacks Noto Sans SC, Noto Sans KR, Noto Emoji.
- Order: title, source URL, Summary, Key Takeaways, each topic with time and `youtu.be` link, Flashcards, Quiz, Answers.
- Question sections omit answers. Answers section includes flashcard answers and quiz letter, correct choice, explanation.
- Headings are English: `Summary`, `Key Takeaways`, `Flashcards`, `Quiz`, `Answers`.
- Export reads only `study_pack.json`. Missing Markdown does not block export.

A previous verification found CJK and emoji titles failed until fallback fonts were added. The backend must keep that coverage.

---

## 8. Data models, schemas, and contracts

**Verified.** Stored JSON uses snake_case field names.

`transcript.json`:

```json
{
  "video_id": "dQw4w9WgXcQ",
  "language": "English",
  "language_code": "en",
  "is_generated": false,
  "snippets": [{ "text": "...", "start": 1.36, "duration": 1.68 }]
}
```

Required: `video_id`, `language_code`, `is_generated`, and each snippet `text`, `start`, `duration`. `language` is stored. Empty `snippets` is invalid for notes.

`metadata.json`:

```json
{
  "video_id": "...",
  "source_url": "...",
  "title": "...",
  "channel": "..."
}
```

`study_pack.json`:

```json
{
  "video_id": "...",
  "title": "...",
  "source_url": "...",
  "language_code": "en",
  "summary": "...",
  "takeaways": ["..."],
  "topics": [{
    "title": "...",
    "start": 1.36,
    "explanation": "...",
    "subtopics": [{ "title": "...", "explanation": "..." }],
    "definitions": [{ "term": "...", "definition": "..." }],
    "key_concepts": ["..."],
    "examples": ["..."]
  }],
  "flashcards": [{ "prompt": "...", "answer": "...", "start": 1.36 }],
  "quizzes": [{
    "stem": "...",
    "choices": ["...", "...", "..."],
    "correct_index": 0,
    "explanation": "...",
    "start": 1.36
  }],
  "model": "gemini-3.5-flash-lite",
  "recall_model": "gemini-3.5-flash-lite"
}
```

Non-blank strings are stripped and must stay non-empty. `start >= 0`. Topics, takeaways, flashcards (when present as a recall batch), and quizzes (when present as a recall batch) are non-empty lists. A notes-only pack may have empty recall lists.

On-disk layout under `<output_root>/<video_id>/`:

- `transcript.json`, `metadata.json`
- `study_pack.json`, `notes.md`
- `recall.md`
- `study.pdf`

---

## 9. File storage, caching, locking, and concurrency

**Verified.**

- Output root defaults to `./output` relative to the process cwd. Toml `output_dir` overrides. Absolute toml paths stay absolute.
- Per-video non-blocking exclusive `fcntl` lock on `<output_root>/.lock-<video_id>`. A second writer raises `StoreLocked`. Services map that to the generic failure message for that command.
- Ingest write: mkdir temp `.tmp-<id>-<pid>`, write both JSON files, re-validate, rename existing dir to `.bak-<id>-<pid>`, rename temp into place, delete backup. On failure, restore backup.
- Notes/recall/export publish under the same lock. They compare transcript or pack bytes to the bytes read at the start (`TranscriptChanged` / `PackChanged`).
- Notes publish removes `recall.md` and `study.pdf`. Recall publish removes `study.pdf`. Ingest replace removes the whole directory.
- Cache hits still take the lock for reads.
- Files have no TTL. They stay until refresh, force, or manual deletion.

**Implementation detail.** POSIX `fcntl` locks, pid-suffixed temp names, and directory rename are local-CLI techniques. The backend needs equivalent atomic publish and per-video exclusion, not the same syscalls.

---

## 10. Error handling and edge cases

**Verified** messages (CLI stderr, exit 1 unless noted):

| Case | Message |
| --- | --- |
| Invalid URL | `Invalid YouTube video URL` |
| Invalid toml | `Invalid config: youtube-notes.toml` |
| No captions | `No transcript available for video <id>` |
| Language miss | `No transcript available for language <code> on video <id>` |
| Blocked | `YouTube blocked the transcript request from this network` |
| Unavailable | `Video <id> is unavailable` |
| Disabled | `Transcripts are disabled for video <id>` |
| Age-restricted | `Video <id> is age-restricted and transcripts cannot be fetched` |
| Other ingest failure | `Ingest failed` |
| Invalid ingest cache | `Stored files for video <id> are invalid; run youtube-notes ingest <url> --refresh` |
| Missing transcript for notes | `No transcript found for video <id>; run youtube-notes ingest <url> first` |
| Invalid stored ingest files for notes | `Stored files for video <id> are invalid; run youtube-notes ingest <url> --force` |
| Invalid notes pack | `Study notes for video <id> are invalid; run youtube-notes notes <url> --refresh` |
| Invalid notes model output | `The model returned invalid study notes for video <id>` |
| Other notes failure | `Note generation failed` |
| Missing pack for recall/export | `No study notes found for video <id>; run youtube-notes notes <url> first` |
| Invalid pack for recall | `Study notes for video <id> are invalid; run youtube-notes notes <url> --refresh` |
| Invalid pack for export | `Study notes for video <id> are invalid; run youtube-notes notes <url> --force` |
| Invalid recall model output | `The model returned invalid recall items for video <id>` |
| Other recall failure | `Recall generation failed` |
| Missing recall for export | `No recall items found for video <id>; run youtube-notes recall <url> first` |
| Other export failure | `PDF export failed` |

Success warnings (stderr, exit 0): auto-generated captions; oEmbed failure; removed study notes; removed recall items; removed PDF.

Notes still tell the user `--force` for invalid ingest files, while ingest itself says `--refresh`. Both flags currently do the same thing. Export still says `--force` for an invalid pack; recall says `--refresh`.

Concurrent lock failure is not given its own CLI message.

---

## 11. Configuration and environment variables

**Verified.**

| Source | Keys |
| --- | --- |
| Process env, then `.env` in cwd if the process value is unset or empty | `YOUTUBE_NOTES_MODEL`, `OPENAI_API_KEY`, `OPENAI_BASE_URL` |
| `youtube-notes.toml` in cwd | `model`, `output_dir`, `language` only |
| CLI flag | `--language` wins over toml language |

Precedence for model: env/`.env`, then toml `model`, then fail. API key is never read from toml. Toml with `api_key`, unknown keys, non-string values, or parse errors is invalid. `.env` fills only the three model variables.

The CLI has no listen port, no data-dir env besides toml `output_dir`, and no log level.

A local `.env` exists in the CLI tree. Its secret values are not copied into this backend documentation.

---

## 12. Tests, coverage, and known limitations

**Verified.** Default suite: `uv run pytest tests -vv`. Live ingest: `YOUTUBE_NOTES_LIVE=1 uv run pytest tests -m live -vv`. Default run skips `live`. LLM calls in the default suite use fakes.

Test files: `test_ingest.py`, `test_notes.py`, `test_recall.py`, `test_export.py`, `test_cli.py`, `test_adapters.py`, `test_config.py`, `test_live.py`, plus `fakes.py` and `conftest.py`. Test names carry requirement ids such as `ING-01`.

Known limitations:

- Unofficial caption APIs break when YouTube changes internals.
- Age-restricted videos cannot be fetched; cookie login is unavailable in the Python library.
- YouTube may block datacenter IPs.
- No progress output.
- No playlist ingest.
- PDFKit-equivalent fallback in Python uses fpdf2 `set_fallback_fonts`; TypeScript PDF libraries generally lack that helper.
- Export cache hit does not re-validate the pack.
- `StudyPack.title` may be empty; the PDF readability check then passes on an empty string.
- `music.youtube.com` and `youtube-nocookie.com` are not accepted.
- Single-process file locks; no multi-host story.

---

## Behavior the backend must preserve

Preserve these as product rules, not as Python code:

1. URL acceptance and rejection rules, including storing `source_url` as submitted.
2. Caption track selection, including manual-over-generated and `en` / `en-*` / first-track order.
3. Timestamped snippets with `text`, `start`, `duration`.
4. oEmbed title/channel, with video-id fallback and a warning.
5. Study pack, flashcard, and quiz schemas and validation, including timestamp equality rules and per-topic recall coverage.
6. Chunking, batching, summary staging, one validation retry, fail-closed generation.
7. Markdown and PDF section order, time format, deep links, and answer separation.
8. Cache keys and invalidation of downstream artifacts.
9. OpenAI-compatible provider configuration and the listed error messages.
10. Auto-generated caption warning.
11. Failures leave previous successful artifacts intact.

---

## Implementation details to redesign

Do not copy these into the NestJS backend:

- Typer CLI, process exit codes, stdout path printing as the only success channel.
- Pydantic, `fcntl`, `tomllib`, pid temp files, Python OpenAI SDK.
- Four separate user-facing commands as the only way to produce a study pack. The API may run a pipeline job; step-level refresh remains available.
- `youtube-notes.toml` as the primary config file. Environment variables are the backend source of truth. A toml file is optional compatibility, not required.
- POSIX-only locks. Use a store-level mutex that works in Docker on Linux.
- Synchronous request/response for LLM work. Notes and recall take minutes; the API must accept a job and expose status.

JSON field names on stored documents should stay snake_case so artifacts remain compatible with the CLI contracts. That is a contract choice, not a Python detail.
