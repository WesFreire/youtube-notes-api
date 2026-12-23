# PDF Export verification

verified_sha: 8b638aa66de792718133d97901a196b0fcb80b49
fix_pass_sha: 1198035e6a2761b2d64ec30638ae4abcb5d467f0
**Verdict**: FAIL
**Proofs**: `proofs.md` at 8b638aa
**Verifier**: independent sub-agent (author != verifier)

## Findings

| Finding | Probe | Fix | Closed |
| --- | --- | --- | --- |
| Export succeeds and extractable text drops stored CJK punctuation: topic explanation `节点和边。`, flashcard `什么是图？`, and quiz stem `グラフとは？` appear as `节点和边`, `什么是图`, and `グラフとは` with a NUL in place of `。` / `？` (PDF-05 requires those fields as stored) | seeded the CLI CJK pack fields and ran `ExportService.run(dQw4w9WgXcQ, false)`: `{ ok: true }`; extract included `关于图的讲座 📚`, `グラフはつながりを表す`, `그래프는 연결이다`, `图论 ✨`, `隣接`, `지하철 노선도`, `节点和边 ✅`, `点と線`, `正解です 🎉`; `节点和边。`, `什么是图？`, and `グラフとは？` were absent | send CJK punctuation and fullwidth characters to a bundled Noto font that contains those glyphs | 1198035e6a2761b2d64ec30638ae4abcb5d467f0 |

## Notes

- PDF-05 and PDF-14 proofs use Latin body text and titles without `。` or `？`.
- Hangul extract inserts spaces between syllables; whitespace-normalized `그래프는 연결이다` still matched.
- PDF-12 fills `<url>` from `pack.source_url`; PDF-11 and PDF-16 use the optional `sourceUrl` or the stored metadata URL.
- `NotesService.run` does not take the per-video mutex; export publish still holds that lock and fails closed on changed pack bytes.
