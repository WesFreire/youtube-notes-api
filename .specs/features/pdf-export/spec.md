# PDF Export Specification

**Approved**: 2026-12-23 - user: "approve specs"

## Problem Statement

JSON and Markdown are awkward to print. This feature renders one A4 PDF from the saved pack, with the same timestamps and a later Answers section.

## Goals

- [ ] Write a readable `study.pdf`
- [ ] Include notes, takeaways, flashcards, and quizzes
- [ ] Never call the LLM

## Out of Scope

| Feature | Reason |
| --- | --- |
| REST download | `video-jobs` |
| Notes-only PDF | CLI Q4: recall required |
| US Letter | CLI Q8: A4 |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Report success with an empty or unreadable PDF | PDF-04 |
| N2 | Change the pack or Markdown files | PDF-08 |
| N3 | Call the LLM | PDF-09 |
| N4 | Put answers in the question sections | PDF-06 |
| N5 | Leave a partial PDF after failure | PDF-10 |

## External behavior

None - export reads local files and writes a local PDF.

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| PDF library | pdfkit plus bundled Noto fonts | Architecture recommendation; CJK/emoji required by CLI verification | y - Q-cli preserve |

**Open questions:** none - all resolved or logged above.

## Answers

- Q5 PDF: "Yes: pipeline includes PDF export (Recommended)" - PDF-01, PDF-02; video-jobs JOB-04
- Q-cli preserve: "Preserve the existing CLI's business behavior and data contracts wherever appropriate" - Assumptions PDF library, PDF-05, PDF-14
- Cold review H6: "Resolve every High finding (H1–H9)." - PDF-11, PDF-12, PDF-16
- Cold design review: "Apply all proposed spec corrections and I will re-approve the specs" - PDF-01, PDF-04, PDF-05, PDF-07, PDF-11, PDF-12, PDF-16, PDF-17, PDF-18, PDF-19
- Spec re-approval: "approve specs" - PDF-01, PDF-04, PDF-05, PDF-07, PDF-11, PDF-12, PDF-16, PDF-17, PDF-18, PDF-19

## User Stories

### P1: Export a printable PDF ⭐ MVP

**User Story**: As a pipeline stage, I want one PDF of the study pack so a client can download it.

**Why P1**: The requested API includes PDF download.

**Acceptance Criteria**:

1. **PDF-01** WHEN export runs and the run is not a PDF-13 cache hit THEN the system SHALL read `study_pack.json`
2. **PDF-02** WHEN export succeeds THEN the system SHALL write `DATA_DIR/<video_id>/study.pdf`
3. **PDF-03** WHEN export succeeds THEN `study.pdf` SHALL be an A4 PDF
4. **PDF-04** WHEN export succeeds THEN the file SHALL start with `%PDF`, contain at least one page, and yield extractable text that includes the pack title after both the title and the extracted text are whitespace-normalized
5. **PDF-05** WHEN export succeeds THEN extractable text SHALL include the pack title, source URL, summary, takeaways, topic titles, topic explanations, subtopics, definitions, key concepts, examples, flashcards, quizzes, and answers as stored
6. **PDF-06** WHEN export succeeds THEN Flashcards and Quiz sections SHALL NOT include answers, and Answers SHALL list flashcard answers and quiz letter, choice, and explanation
7. **PDF-07** WHEN export succeeds THEN topic, card, and quiz timestamps SHALL use `m:ss` below one hour and `h:mm:ss` from one hour, with seconds equal to `int(start)` truncated toward zero, and `https://youtu.be/<video_id>?t=<seconds>`
8. **PDF-08** The system SHALL leave `study_pack.json`, ingest files, `notes.md`, and `recall.md` unchanged
9. **PDF-09** The system SHALL make no model request during export
10. **PDF-10** IF export fails after writing starts THEN the system SHALL leave no new PDF and SHALL keep any previous `study.pdf`
11. **PDF-11** IF the run is not a PDF-13 cache hit and the pack is missing THEN the system SHALL fail with `No study notes found for video <video_id>; run youtube-notes notes <url> first`. `<url>` in PDF-11, PDF-12, and PDF-16 SHALL be the video `source_url` known to the pipeline, including when the pack file is missing
12. **PDF-12** IF the run is not a PDF-13 cache hit and flashcards or quizzes are empty THEN the system SHALL fail with `No recall items found for video <video_id>; run youtube-notes recall <url> first`
13. **PDF-13** WHEN `study.pdf` exists and refresh is false THEN the system SHALL reuse the file, SHALL make no model request, and SHALL NOT re-read the pack for validation
14. **PDF-14** WHEN a pack title contains CJK, Hangul, kana, or emoji THEN export SHALL still satisfy PDF-04
15. **PDF-15** WHEN the pack is valid and Markdown files are missing THEN export SHALL still succeed
16. **PDF-16** IF the run is not a PDF-13 cache hit and the stored pack fails the stored StudyPack schema used by notes and recall, including empty `topics`, THEN the system SHALL fail with `Study notes for video <video_id> are invalid; run youtube-notes notes <url> --force` and SHALL write no new PDF
17. **PDF-17** WHEN export publishes THEN the system SHALL hold the per-video mutex and SHALL fail closed if `study_pack.json` bytes differ from the bytes read
18. **PDF-18** WHEN refresh is true THEN export SHALL re-read the pack and replace `study.pdf`
19. **PDF-19** IF render, readability, pack-bytes, or publish fails THEN the system SHALL fail with `PDF export failed` and SHALL write no new PDF

**Independent Test**: Seed a pack with recall, export, extract text, confirm title, timestamps, and Answers; repeat with a CJK title.

---

## Sources

- `.specs/backend/analysis.md` section 7
- CLI pdf-export spec and verification finding on CJK/emoji
- `.specs/backend/cold-review.md` H6
