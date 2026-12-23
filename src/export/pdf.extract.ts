import { createRequire } from 'node:module';

const requirePdf = createRequire(__filename);

export type PdfExtract = {
  pages: number;
  text: string;
  width: number;
  height: number;
};

type PdfJs = {
  getDocument: (src: { data: Uint8Array; useSystemFonts?: boolean }) => {
    promise: Promise<{
      numPages: number;
      getPage: (index: number) => Promise<{
        getViewport: (opts: { scale: number }) => { width: number; height: number };
        getTextContent: () => Promise<{
          items: Array<{ str?: string }>;
        }>;
      }>;
    }>;
  };
};

export async function extractPdf(bytes: Buffer): Promise<PdfExtract> {
  const pdfjs = requirePdf('pdfjs-dist/legacy/build/pdf.js') as PdfJs;
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: false,
  }).promise;
  const parts: string[] = [];
  let width = 0;
  let height = 0;
  for (let index = 1; index <= doc.numPages; index += 1) {
    const page = await doc.getPage(index);
    const viewport = page.getViewport({ scale: 1 });
    if (index === 1) {
      width = viewport.width;
      height = viewport.height;
    }
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => item.str ?? '').join(' '));
  }
  return {
    pages: doc.numPages,
    text: parts.join(' '),
    width,
    height,
  };
}

export function normalizeWhitespace(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(' ');
}
