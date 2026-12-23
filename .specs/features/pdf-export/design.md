# PDF Export Design

**Spec**: `.specs/features/pdf-export/spec.md`
**Status**: Draft
**Reviewed**: review.md

## Architecture Overview

`ExportService.run(videoId, refresh)` checks the PDF-13 cache hit before any pack read. On a miss it reads the pack, validates it, requires non-empty recall lists, renders A4 PDF with pdfkit, checks readability, and publishes `study.pdf` if pack bytes are unchanged.

## Components

### PdfRenderer
- **Location**: `src/export/pdf.renderer.ts`
- Fonts in `src/export/fonts/`: `DejaVuSans.ttf`, `DejaVuSans-Bold.ttf`, `NotoSansSC.ttf`, `NotoSansKR.ttf`, `NotoEmoji.ttf`, plus each font's license file.
- Font runs: DejaVu for Latin and other glyphs those files cover; Noto Sans SC for CJK unified ideographs `U+4E00–U+9FFF`, extensions `U+3400–U+4DBF`, and kana `U+3040–U+30FF`; Noto Sans KR for Hangul syllables `U+AC00–U+D7AF` and Jamo `U+1100–U+11FF`; Noto Emoji for emoji `U+1F300–U+1FAFF`, `U+2600–U+27BF`, and `U+FE0F`.
- Layout order: title, source URL, Summary, Key Takeaways, each topic with time and visible `youtu.be` link, topic explanation, subtopics, definitions, key concepts, examples, Flashcards, Quiz, Answers.
- Question sections omit answers. Answers lists flashcard answers and quiz letter, correct choice, and explanation.
- Time format: `m:ss` below one hour, `h:mm:ss` from one hour, seconds `int(start)` truncated toward zero.
- Readability extract uses `pdfjs-dist`.

### ExportService
- **Location**: `src/export/export.service.ts`
- Signature: `run(videoId, refresh)`.
- If `study.pdf` exists and refresh is false, return that file and do not read the pack.
- If refresh is true, re-read the pack and replace `study.pdf`.
- Then: missing pack fails with PDF-11; invalid pack or zero topics fails with PDF-16; empty flashcards or quizzes fails with PDF-12.
- Invalid pack means failure of the stored StudyPack schema used by notes and recall, including empty `topics`.
- Missing Markdown does not block export.
- Write `DATA_DIR/<video_id>/study.pdf`.
- `<url>` in failure messages is the pipeline `source_url`, including when the pack file is missing.
- Render, readability, pack-byte, or publish failure returns `PDF export failed` and writes no new PDF.

### Publish
- Hold the per-video mutex.
- Write a temp PDF, compare `study_pack.json` bytes to the bytes read, rename into place.
- On failure, restore the previous PDF and delete the temp file.

## Must never

| # | Mechanism |
| --- | --- |
| N1 | Pre-publish check: bytes start with `%PDF`, at least one page, and whitespace-normalized extractable text includes the pack title |
| N2 | Export store writes only study.pdf |
| N3 | ExportModule does not import LlmModule |
| N4 | Renderer writes answers only in the Answers section |
| N5 | Mutex, temp file, pack-byte compare, rename, restore previous PDF, delete temp |

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| PDFKit no fallback fonts | pdf.renderer.ts | Missing CJK/emoji | Font-run helper and PDF-14 tests |

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Text extract | pdfjs-dist | PDF-04 needs extractable title |
