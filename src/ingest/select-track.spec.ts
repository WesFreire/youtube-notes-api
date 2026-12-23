import type { CaptionTrack } from '../youtube/caption-client';
import { LanguageNotFound, selectTrack } from './select-track';

const tracks: CaptionTrack[] = [
  { language: 'German', language_code: 'de-DE', is_generated: false },
  { language: 'English (auto-generated)', language_code: 'en', is_generated: true },
  { language: 'English', language_code: 'en', is_generated: false },
  { language: 'English (US)', language_code: 'en-US', is_generated: false },
];

describe('selectTrack', () => {
  it('ING-06 selects en when effective language is unset and en is present', () => {
    expect(selectTrack(tracks, undefined).language_code).toBe('en');
  });

  it('ING-06 selects the first en-* code when en is absent', () => {
    const withoutEn = tracks.filter((track) => track.language_code !== 'en');
    expect(selectTrack(withoutEn, undefined).language_code).toBe('en-US');
  });

  it('ING-06 selects the first listed track when no English track exists', () => {
    const noEnglish = tracks.filter(
      (track) => !track.language_code.startsWith('en'),
    );
    expect(selectTrack(noEnglish, undefined).language_code).toBe('de-DE');
  });

  it('ING-07 selects a track whose language_code equals the set effective language', () => {
    expect(selectTrack(tracks, 'de-DE')).toEqual({
      language: 'German',
      language_code: 'de-DE',
      is_generated: false,
    });
  });

  it('ING-11 stores the manual track when both manual and generated exist for the selected language', () => {
    expect(selectTrack(tracks, 'en')).toEqual({
      language: 'English',
      language_code: 'en',
      is_generated: false,
    });
  });

  it('ING-23 throws LanguageNotFound when the set language has no matching track', () => {
    expect(() => selectTrack(tracks, 'zz')).toThrow(LanguageNotFound);
  });
});
