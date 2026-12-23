import { join } from 'node:path';

export const FONT_DIR = join(__dirname, 'fonts');

export function fontPath(name: string): string {
  return join(FONT_DIR, name);
}

export function fontForCodePoint(code: number, bold: boolean): string {
  if (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xffef)
  ) {
    return 'noto-sc';
  }
  if (
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0x1100 && code <= 0x11ff)
  ) {
    return 'noto-kr';
  }
  if (
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x2600 && code <= 0x27bf) ||
    code === 0xfe0f
  ) {
    return 'noto-emoji';
  }
  return bold ? 'dejavu-bold' : 'dejavu';
}
