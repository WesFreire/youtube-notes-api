# Transcript Ingest Design

**Spec**: `.specs/features/transcript-ingest/spec.md`
**Status**: Draft
**Reviewed**: review.md

## Architecture Overview

`IngestService.run(url, language, refresh)` parses the URL, resolves effective language, checks cache under the per-video mutex, lists and fetches captions through `CaptionClient`, fetches oEmbed through `MetadataClient`, and publishes files through `ArtifactStore`.

```mermaid
sequenceDiagram
  participant S as IngestService
  participant C as CaptionClient
  participant M as MetadataClient
  participant D as ArtifactStore
  S->>S: parse URL and resolve effective language
  S->>D: lock and cache lookup
  alt invalid cache and refresh false
    D-->>S: ING-22 failure
  else hit and refresh false
    D-->>S: transcript and ING-20 warning if generated
  else miss or refresh true
    S->>C: listTracks
    S->>S: select_track
    S->>C: fetchTrack language_code and is_generated
    S->>M: oEmbed
    S->>D: atomic directory replace
  end
```

## Components

### parseVideoId
- **Location**: `src/youtube/urls.ts`
- **Interfaces**: `parseVideoId(url: string): string`
- Trim the URL. Accept `http`/`https` only; hosts `youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`; paths `/watch?v=`, `/shorts/`, `/embed/`, `/live/`; 11-character `[A-Za-z0-9_-]` id. Reject playlist URLs with no video id.
- Failure throws `InvalidVideoUrl`. `IngestService` maps that to `Invalid YouTube video URL` before any cache or network call.
- Caption and oEmbed adapters receive this parsed id, never the raw client string.

### YoutubeTranscriptPlusCaptionClient
- **Location**: `src/youtube/captions.adapter.ts`
- **Interfaces**: `listTracks(videoId)`, `fetchTrack(videoId, languageCode, isGenerated)`
- Injection token: `CAPTION_CLIENT`.
- Library: `youtube-transcript-plus` 2.0.5. Player client in that library is `ANDROID` `20.10.38`, the same client name and version as CLI `youtube-transcript-api` 1.2.6.
- Does not call `fetchTranscript({ lang })` to choose the track.
- Does not use `listLanguages` return values as the track source, because that helper omits `baseUrl`.

#### `playerFetch` response lifecycle

`playerFetch` replaces the library player POST. After the hook returns, the library calls `playerRes.json()` on that same Response. A hook that reads the original body leaves the library unable to parse tracks. A hook that does not clone cannot see `captionTracks` or `playabilityStatus`.

Required sequence for every player POST:

1. The adapter constructs `YoutubeTranscript` with a `playerFetch` hook and calls `listLanguages(videoId)`. That public method invokes `_fetchCaptionTracks`, which invokes `playerFetch`.
2. The hook performs the player POST, or calls the same default fetch the library would use.
3. If the watch-page GET or player POST returns HTTP 429, the adapter records blocked and still returns the Response so the library can finish. Mapping then uses ING-15, not unavailable.
4. The hook clones the Response: `const clone = response.clone()`.
5. The hook parses `clone.json()` and stores that object as call-local captured player JSON for this `videoId`.
6. The hook returns the original Response. The original body remains unread.
7. The library reads the original body with `playerRes.json()`.
8. `listLanguages` may succeed or throw. The adapter then applies playability mapping to the captured JSON before translating a library error.
9. `listTracks` maps tracks from `captions.playerCaptionsTracklistRenderer.captionTracks`, with top-level `playerCaptionsTracklistRenderer.captionTracks` as fallback. `kind === 'asr'` means generated. `language` is `name.runs[0].text`, else `name.simpleText`, else `languageCode`.
10. `fetchTrack` re-reads the call-local capture for that `videoId`, re-checks `videoDetails.videoId` when present, selects the `captionTracks` entry whose `languageCode` equals the selected code and whose generated flag equals the selected flag, downloads that entry's `baseUrl` or `url` with the adapter's own HTTP client, strips `fmt`, and parses XML.

Captured JSON is call-local. A shared adapter instance must not keep one global capture that a concurrent ingest can overwrite.

If clone, capture, or `listLanguages` fails in INGEST-SPIKE, stop and switch to `youtubei.js` before coding this adapter.

INGEST-SPIKE on 2026-12-23 recorded that this clone path works against YouTube. Evidence is in the ingest spec External behavior.

#### Playability mapping

Apply this order to captured player JSON before other caption mapping:

| Captured fields | Domain failure |
| --- | --- |
| HTTP 429 on watch page, player POST, or transcript GET | blocked, ING-15 |
| `status` `LOGIN_REQUIRED` and `reason` `This video may be inappropriate for some users.` | age-restricted, ING-18 / ING-32 |
| `status` `LOGIN_REQUIRED` and `reason` `Sign in to confirm you’re not a bot` | blocked, ING-15 / ING-35 |
| `status` `ERROR` and `reason` `This video is unavailable` | unavailable, ING-16 / ING-37 |
| `status` `LOGIN_REQUIRED` with any other or missing reason | `Ingest failed`, ING-36 |
| `status` `OK`, missing captions, library `YoutubeTranscriptDisabledError` | disabled, ING-17 |
| library `YoutubeTranscriptTooManyRequestError`, HTTP 429, or recaptcha HTML | blocked, ING-15 |
| library `YoutubeTranscriptVideoUnavailableError` when the response was not 429 | unavailable, ING-16 |
| library `YoutubeTranscriptNotAvailableLanguageError` | language miss, ING-23 |
| library `YoutubeTranscriptNotAvailableError` | no transcript, ING-14 |
| any other caption failure | `Ingest failed` |

The apostrophe in the bot reason is U+2019, matching `youtube-transcript-api` 1.2.6.

Age-restricted detection cannot fire when ANDROID returns `OK` with captions, when `reason` is absent, or when `reason` is localized. Those cases are spike blockers, not silent remaps.

#### Video id check

Caption XML has no video id. After capture, if `videoDetails.videoId` is present and differs from the parsed id, fail with `Ingest failed`. If that field is absent, do not fail for that reason alone. Stored `video_id` is the parsed URL id.

#### XML parse

Parse timedtext `<text start="…" dur="…">`. Map `start` to snippet `start`. Map `dur` to snippet `duration`, default `0` when `dur` is absent. Apply the 30s abort to the track download as well as the player POST.

#### Other adapter rules

- Maps `offset` to `start` when the library helper is used for parse tests.
- 30s abort on caption HTTP. Retries timeout and connection up to 3 attempts. Does not retry blocked, age-restricted, missing, disabled, unavailable, or invalid URL.
- INGEST-SPIKE on 2026-12-23 downloaded both selected `en` track URLs for `dQw4w9WgXcQ`.

### OEmbedMetadataClient
- **Location**: `src/youtube/metadata.adapter.ts`
- Injection token: `METADATA_CLIENT`.
- GET `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<video_id>&format=json`.
- Timeout 10s. Map `title` and `author_name`. Any failure returns null.

### IngestService
- **Location**: `src/ingest/ingest.service.ts`
- Signature: `run(url, language, refresh)`.
- Depends on `CAPTION_CLIENT` and `METADATA_CLIENT`, not concrete adapters.
- Effective language: call `language` if non-empty, else `YOUTUBE_NOTES_LANGUAGE` if non-empty, else unset.
- Unset effective language selects `en`, then `en-*`, then the first listed track, and cache-hits any valid stored language.
- Set effective language selects that exact `language_code`. A different stored code is a cache miss that replaces the directory.
- Track preference after language selection: manual over generated.
- Hold the per-video mutex across cache validation, invalid-file reads, and publish. The mutex waits.
- Ingest files are invalid when `transcript.json` or `metadata.json` is missing, transcript lacks `video_id`, `language_code`, `is_generated`, or a snippet `text`, `start`, or `duration`, or metadata lacks `video_id`, `source_url`, `title`, or `channel`.
- If the directory exists, files fail that check, and refresh is false: return `Stored files for video <video_id> are invalid; run youtube-notes ingest <url> --refresh` and make no caption or oEmbed call.
- If refresh is true: skip cache reuse, fetch, and replace the directory.
- On cache hit and on publish, record `Warning: captions for <video_id> are auto-generated` when `is_generated` is true.
- On oEmbed null, store the video id as title and channel and record `Warning: could not fetch video metadata for <video_id>`.
- On directory replace, if the previous tree held notes, recall, or PDF, record `Warning: removed study notes for <video_id>; run youtube-notes notes <url> to regenerate`.
- Map each domain failure to the exact spec message, including `<video_id>` and language `<code>` interpolation.

### ArtifactStore
- **Location**: `src/storage/artifact.store.ts`
- Per-video mutex, temp publish, restore on failure.
- Publish `DATA_DIR/<video_id>/` as a directory containing only `transcript.json` and `metadata.json` with the CLI snake_case fields.
- Replace the whole directory so notes, recall, and PDF disappear with the old tree.
- This feature owns files and the mutex. SQLite arrives with video-jobs.

## Must never

| # | Mechanism |
| --- | --- |
| N1 | Store parsed id; reject a present `videoDetails.videoId` mismatch |
| N2 | Empty snippets fail before publish |
| N3 | Zod transcript schema requires start and duration |
| N4 | Publish via temp dir; on failure delete temp and restore backup |
| N5 | `fetchTrack` matches `language_code` and `is_generated`; `select_track` prefers manual |
| N6 | `playerFetch` clones the Response, parses the clone, and returns the original unread body |

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Public fetch cannot select manual track | captions adapter | Wrong captions | AD-006 cloned player JSON URL fetch; INGEST-SPIKE before coding |
| Live ANDROID age-gate payload | captions adapter | Wrong error message | AD-007 ING-32 predicate; INGEST-SPIKE 2026-12-23 matched |
| `playerFetch` body consumed twice | captions adapter | Library cannot parse tracks | ING-34 clone and return original |
| Caption XML has no video id | captions adapter | Invented mismatch check | AD-014 `videoDetails.videoId` when present |
| Library accepts bare ids | captions adapter | CLI URL rules broken | Pass parsed id only |
| Shared adapter capture | captions adapter | Wrong video captions | Call-local capture keyed by `videoId` |
| Watch or player HTTP 429 | captions adapter | Mapped as unavailable | Treat 429 as blocked before library mapping |

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Caption port | `CAPTION_CLIENT` token | Fake in tests |
| Track fetch | Cloned player JSON URL, not `fetchTranscript({ lang })` | AD-006 |
| Age-restricted | Exact CLI `LOGIN_REQUIRED` plus age reason | AD-007 |
| Video id mismatch | Player `videoDetails.videoId` when present | AD-014 |
| Mutex | Wait | Same exclusion as the CLI lock |
