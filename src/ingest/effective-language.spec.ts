import { resolveEffectiveLanguage } from './effective-language';

describe('resolveEffectiveLanguage', () => {
  it('ING-33 uses the call language when that argument is a non-empty string', () => {
    expect(resolveEffectiveLanguage('pt-BR', 'en')).toBe('pt-BR');
  });

  it('ING-33 uses YOUTUBE_NOTES_LANGUAGE when the call language is unset', () => {
    expect(resolveEffectiveLanguage(undefined, 'ja')).toBe('ja');
  });

  it('ING-33 treats empty call language and empty env language as unset', () => {
    expect(resolveEffectiveLanguage('', '')).toBeUndefined();
    expect(resolveEffectiveLanguage(undefined, undefined)).toBeUndefined();
  });
});
