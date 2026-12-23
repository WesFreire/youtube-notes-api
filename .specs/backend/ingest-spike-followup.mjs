import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const lib = await import(
  pathToFileURL(
    "/tmp/ingest-spike/node_modules/youtube-transcript-plus/dist/youtube-transcript-plus.mjs",
  ).href
);
const { YoutubeTranscript, listLanguages } = lib;

const CANDIDATES = [
  "Eto_2_VKJRI",
  "3sibOgsok1Q",
  "bo9hXBdTfzQ",
  "sOnqjkJTMaA",
  "oHg5SJYRHA0",
  "xxxxxxxxxxx",
];

function errInfo(error) {
  return {
    name: error?.name ?? error?.constructor?.name ?? "Error",
    message: String(error?.message ?? error),
  };
}

async function probe(videoId) {
  const store = { watchStatus: null, playerStatus: null, recaptcha: false };
  const yt = new YoutubeTranscript({
    videoFetch: async ({ url, lang, userAgent, signal }) => {
      const response = await fetch(url, {
        headers: {
          ...(lang ? { "Accept-Language": lang } : {}),
          ...(userAgent ? { "User-Agent": userAgent } : {}),
        },
        signal,
      });
      store.watchStatus = response.status;
      const clone = response.clone();
      const body = await clone.text();
      store.recaptcha = body.includes('class="g-recaptcha"');
      return response;
    },
    playerFetch: async ({ url, method, body, headers, lang, userAgent, signal }) => {
      const response = await fetch(url, {
        method: method ?? "POST",
        headers: {
          ...(lang ? { "Accept-Language": lang } : {}),
          ...(userAgent ? { "User-Agent": userAgent } : {}),
          ...headers,
        },
        body,
        signal,
      });
      store.playerStatus = response.status;
      const clone = response.clone();
      try {
        store.playerJson = await clone.json();
      } catch (error) {
        store.playerParseError = errInfo(error);
      }
      return response;
    },
  });
  let listError = null;
  let languages = null;
  try {
    languages = await yt.listLanguages(videoId);
  } catch (error) {
    listError = errInfo(error);
  }
  const playability = store.playerJson?.playabilityStatus ?? null;
  const tracks =
    store.playerJson?.captions?.playerCaptionsTracklistRenderer?.captionTracks ??
    [];
  return {
    videoId,
    watchStatus: store.watchStatus,
    playerStatus: store.playerStatus,
    recaptcha: store.recaptcha,
    playabilityStatus: playability
      ? { status: playability.status, reason: playability.reason ?? null }
      : null,
    captionsPresent: Boolean(store.playerJson?.captions),
    captionTrackCount: Array.isArray(tracks) ? tracks.length : 0,
    languages,
    listError,
  };
}

const results = [];
for (const videoId of CANDIDATES) {
  results.push(await probe(videoId));
}

try {
  await listLanguages("not-a-valid-id");
  results.push({ videoId: "not-a-valid-id", threw: false });
} catch (error) {
  results.push({ videoId: "not-a-valid-id", ...errInfo(error) });
}

writeFileSync(
  "/Users/wes/Documents/projects/yotubebe-notes-app/youtube-notes-api/.specs/backend/ingest-spike-followup.json",
  JSON.stringify(results, null, 2),
);
console.log(JSON.stringify(results, null, 2));
