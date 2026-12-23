export function resolveEffectiveLanguage(
  language: string | undefined,
  configuredLanguage: string | undefined,
): string | undefined {
  if (language !== undefined && language !== '') {
    return language;
  }
  if (configuredLanguage !== undefined && configuredLanguage !== '') {
    return configuredLanguage;
  }
  return undefined;
}
