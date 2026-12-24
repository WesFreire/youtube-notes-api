# YouTube Notes API

NestJS HTTP API that turns a public YouTube video into study notes, practice questions, and a PDF.

The API listens on port `3000` by default. Interactive docs are at [http://127.0.0.1:3000/docs](http://127.0.0.1:3000/docs).

## Requirements

- Node.js 22
- npm
- A public YouTube video with captions
- An OpenAI-compatible chat model for notes and recall

## Setup

```bash
npm install
```

Create `.env` in this directory. The file is gitignored. Boot loads `.env` from the working directory and does not override a non-empty process value.

```bash
AUTH_JWT_SECRET=replace-with-at-least-32-characters
YOUTUBE_NOTES_MODEL=your-model-name
OPENAI_API_KEY=your-api-key
```

`OPENAI_BASE_URL` is optional. Leave it unset for OpenAI. Set it for another OpenAI-compatible provider, for example Gemini or a local server such as Ollama.

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `AUTH_JWT_SECRET` | yes to listen | none | HS256 secret, at least 32 characters |
| `AUTH_COOKIE_PATH` | no | `/backend` | Refresh cookie Path. Keep `/backend` when the Next.js proxy is the browser origin |
| `AUTH_COOKIE_SECURE` | no | false unless `NODE_ENV=production` | Set `true` to force the `Secure` flag. The Docker image sets `NODE_ENV=production` |
| `AUTH_ALLOWED_ORIGINS` | no | `http://127.0.0.1:3001,http://localhost:3001` | Comma-separated origins allowed on auth POSTs |
| `YOUTUBE_NOTES_MODEL` | yes for generation | none | Chat model name |
| `OPENAI_API_KEY` | yes for a generation cache miss | none | Provider key. Local servers such as Ollama accept any non-empty value |
| `OPENAI_BASE_URL` | no | OpenAI default | OpenAI-compatible endpoint |
| `YOUTUBE_NOTES_LANGUAGE` | no | unset | Default caption language code |
| `PORT` | no | `3000` | HTTP port |
| `DATA_DIR` | no | `./data` | Artifact directory and SQLite parent |
| `JOB_CONCURRENCY` | no | `1` | Parallel pipelines |
| `LOG_LEVEL` | no | `info` | Log level |

The process can listen without a model or key. It cannot listen without `AUTH_JWT_SECRET`. A generation job then fails until those values are set. Restart the API after changing `.env`.

## Run

```bash
npm run build
npm run start:prod
```

For development with rebuilds:

```bash
npm run start
```

Health checks:

- `GET /health/live`
- `GET /health/ready`

Main routes live under `/v1`. Submit a video with `POST /v1/videos` and `{ "url": "https://www.youtube.com/watch?v=..." }`. The pipeline ingests captions, writes notes, generates recall, and exports a PDF.

## Docker

```bash
docker build -t youtube-notes-api .
docker run --rm -p 3000:3000 -v youtube-notes-data:/data \
  -e AUTH_JWT_SECRET \
  -e YOUTUBE_NOTES_MODEL \
  -e OPENAI_API_KEY \
  -e OPENAI_BASE_URL \
  youtube-notes-api
```

The container stores artifacts in `/data`. The image sets `NODE_ENV=production`, so login and refresh set the `Secure` cookie flag. Local `npm run start` and `npm run start:prod` do not.

## Checks

```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
```

`npm test` skips the live YouTube ingest suite. To run it:

```bash
YOUTUBE_NOTES_LIVE=1 npm test -- test/live.e2e-spec.ts
```

The Docker image test needs a working Docker daemon.
