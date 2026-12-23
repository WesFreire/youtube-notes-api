# Study Notes Tasks

**Approved**: 2026-12-23 - user: "approve tasks"
**Slice gate**: `npm test -- src/notes src/llm`
**Run notes**: `npm test -- src/notes src/llm --verbose`
**Build**: `npm run build; npx tsc --noEmit; npm run lint; npm test`

## Slices

- [x] **S1** Read transcript, fake LLM, write pack and Markdown - NOTE-01, NOTE-02, NOTE-03, NOTE-04, NOTE-05, NOTE-07, NOTE-24
  Where: `src/llm/`, `src/notes/`
- [x] **S2** Language prompt, chunking, chunk-local starts, failed chunk, invalid reply retry - NOTE-06, NOTE-08, NOTE-09, NOTE-10, NOTE-11, NOTE-12, NOTE-21, NOTE-22
- [x] **S3** Missing or invalid files, config, provider errors, ingest files unchanged, base URL - NOTE-13, NOTE-14, NOTE-15, NOTE-16, NOTE-19, NOTE-26, NOTE-30
- [x] **S4** Cache hit, model or language miss, invalid pack, refresh drops recall and PDF, summary staging, failed publish, transcript change - NOTE-17, NOTE-18, NOTE-20, NOTE-23, NOTE-25, NOTE-27, NOTE-28, NOTE-29

## Handoff

**Settled mid-build:** none
**Dispatched:** Verifier at 5bcf989 returned
**Walked:** none
