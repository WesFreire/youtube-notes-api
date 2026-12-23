import type { CaptionTrack } from '../youtube/caption-client';
import { NoTranscript } from '../youtube/caption-errors';

export class LanguageNotFound extends Error {
  constructor(readonly language: string) {
    super(language);
    this.name = 'LanguageNotFound';
  }
}

export function selectTrack(
  tracks: CaptionTrack[],
  language: string | undefined,
): CaptionTrack {
  const codes = tracks.map((track) => track.language_code);
  if (codes.length === 0 && language === undefined) {
    throw new NoTranscript();
  }

  let code: string;
  if (language !== undefined) {
    if (!codes.includes(language)) {
      throw new LanguageNotFound(language);
    }
    code = language;
  } else if (codes.includes('en')) {
    code = 'en';
  } else {
    code = codes.find((value) => value.startsWith('en-')) ?? codes[0] ?? '';
  }

  const candidates = tracks.filter((track) => track.language_code === code);
  const selected =
    candidates.find((track) => !track.is_generated) ?? candidates[0];
  if (selected === undefined) {
    throw new LanguageNotFound(language ?? code);
  }
  return selected;
}
