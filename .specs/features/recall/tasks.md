# Recall Tasks

**Approved**: 2026-12-23 - user: "approve tasks"
**Slice gate**: `npm test -- src/recall`
**Run recall**: `npm test -- src/recall --verbose`
**Build**: `npm run build; npx tsc --noEmit; npm run lint; npm test`

## Slices

- [x] **S1** Read pack, fake LLM, write cards, quizzes, Markdown - RECALL-01, RECALL-02, RECALL-03, RECALL-04, RECALL-05, RECALL-08, RECALL-19
  Where: `src/recall/`
- [x] **S2** Coverage, ordering, language, batching - RECALL-06, RECALL-07, RECALL-15, RECALL-17, RECALL-18
- [x] **S3** Retry, missing or invalid pack, files unchanged, batch failure, failed write, provider errors - RECALL-09, RECALL-10, RECALL-11, RECALL-12, RECALL-16, RECALL-20, RECALL-22, RECALL-25
- [x] **S4** Cache hit, model miss, PDF invalidation, model and key checks, refresh regenerate - RECALL-13, RECALL-14, RECALL-21, RECALL-23, RECALL-24, RECALL-26

## Handoff

**Settled mid-build:** none
**Dispatched:** Verifier at 729e6a054701b99ce10699144a00b74007de4613 returned
**Walked:** none
