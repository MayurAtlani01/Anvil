import { PyqPageText } from '@/types';
import { cleanExtractedPages } from './questionParser';

export const MAX_CLIENT_PDF_BYTES = 15 * 1024 * 1024; // 15 MB per file
export const MAX_TOTAL_BATCH_BYTES = 50 * 1024 * 1024; // 50 MB per batch
export const MAX_CLIENT_PDF_PAGES = 80;

export interface ClientPdfExtractResult {
  status: 'extracted' | 'scanned' | 'encrypted' | 'error';
  error?: string;
  pageCount: number;
  pages: PyqPageText[];
}

function decodePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        out += '\n';
        i++;
      } else if (next === 'r') {
        out += '\r';
        i++;
      } else if (next === 't') {
        out += '\t';
        i++;
      } else if (next === '\\' || next === '(' || next === ')') {
        out += next;
        i++;
      } else if (/[0-7]/.test(next)) {
        const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] || next;
        out += String.fromCharCode(parseInt(oct, 8));
        i += oct.length;
      } else {
        out += next;
        i++;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodePdfHexString(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  // UTF-16BE BOM FEFF
  if (clean.toUpperCase().startsWith('FEFF')) {
    let out = '';
    for (let i = 4; i + 3 < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (!Number.isNaN(code) && code >= 9) {
        out += String.fromCharCode(code);
      }
    }
    return out;
  }
  let out = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const code = parseInt(clean.slice(i, i + 2), 16);
    if (!Number.isNaN(code) && (code === 10 || code === 13 || code >= 32)) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function extractTextOperators(contentStream: string): string {
  const lines: string[] = [];
  const btBlocks = contentStream.match(/BT[\s\S]*?ET/g) || [contentStream];

  for (const block of btBlocks) {
    let currentLine = '';
    let i = 0;
    while (i < block.length) {
      const ch = block[i];
      if (ch === '(') {
        // Scan balanced PDF string literal
        let depth = 1;
        let start = i + 1;
        i++;
        while (i < block.length && depth > 0) {
          if (block[i] === '\\') {
            i += 2;
            continue;
          }
          if (block[i] === '(') depth++;
          else if (block[i] === ')') depth--;
          if (depth > 0) i++;
        }
        const literal = block.slice(start, i);
        currentLine += decodePdfLiteral(literal);
        i++;
        continue;
      }

      if (ch === '<' && block[i + 1] !== '<') {
        const end = block.indexOf('>', i + 1);
        if (end !== -1) {
          currentLine += decodePdfHexString(block.slice(i + 1, end));
          i = end + 1;
          continue;
        }
      }

      // Newline triggers in PDF text operators: T*, Td, TD, Tm, ' , "
      if (
        (ch === 'T' && (block[i + 1] === '*' || block[i + 1] === 'd' || block[i + 1] === 'D')) ||
        ch === '\n' ||
        ch === '\r'
      ) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
      }
      i++;
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }
  }

  return lines.join('\n');
}

async function inflateDeflateBytes(bytes: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    return new TextDecoder('latin1').decode(bytes);
  }
  const tryFormat = async (format: 'deflate' | 'deflate-raw'): Promise<string | null> => {
    try {
      const stream = new Blob([bytes.slice().buffer]).stream().pipeThrough(new DecompressionStream(format));
      const ab = await new Response(stream).arrayBuffer();
      return new TextDecoder('latin1').decode(new Uint8Array(ab));
    } catch {
      return null;
    }
  };
  return (await tryFormat('deflate')) ?? (await tryFormat('deflate-raw')) ?? '';
}

function indexObjects(rawLatin1: string): Map<number, string> {
  const map = new Map<number, string>();
  const objRe = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(rawLatin1)) !== null) {
    map.set(Number(m[1]), m[2]);
  }
  return map;
}

import { traversePdfPageObjectIds } from '@/utils/sprint4Helpers';

async function decodeStreamBody(
  objBody: string,
  rawBytes: Uint8Array,
  objStartLatin1Index: number
): Promise<string> {
  const streamMatch = objBody.match(/\bstream(?:\r\n|\n|\r)/);
  const endMatch = objBody.match(/(?:\r\n|\n|\r)?endstream\b/);
  const streamIdx = streamMatch?.index ?? -1;
  const endStreamIdx = endMatch?.index ?? -1;
  if (!streamMatch || streamIdx === -1 || endStreamIdx === -1 || endStreamIdx <= streamIdx) {
    return objBody;
  }

  const dataStart = objStartLatin1Index + streamIdx + streamMatch[0].length;
  const dataEnd = objStartLatin1Index + endStreamIdx;
  if (dataEnd <= dataStart) return '';

  const slice = rawBytes.subarray(dataStart, dataEnd);
  const isFlate = /\/Filter\s*(?:\[[^\]]*)?\/FlateDecode/i.test(objBody.slice(0, streamIdx));
  if (isFlate) {
    return await inflateDeflateBytes(slice);
  }
  return new TextDecoder('latin1').decode(slice);
}

/**
 * Lightweight, zero-dependency browser PDF text extractor using native Web DecompressionStream.
 * Used cleanly offline when the FastAPI pypdf backend is unavailable.
 */
export async function extractPdfPagesInBrowser(
  buffer: ArrayBuffer,
  filename: string
): Promise<ClientPdfExtractResult> {
  if (buffer.byteLength > MAX_CLIENT_PDF_BYTES) {
    return {
      status: 'error',
      error: `'${filename}' exceeds 15 MB per-file limit.`,
      pageCount: 0,
      pages: [],
    };
  }

  const rawBytes = new Uint8Array(buffer);
  const rawLatin1 = new TextDecoder('latin1').decode(rawBytes);

  if (!rawLatin1.trimStart().startsWith('%PDF-')) {
    return {
      status: 'error',
      error: `'${filename}' does not have a valid PDF signature.`,
      pageCount: 0,
      pages: [],
    };
  }

  if (/\/Encrypt\b/.test(rawLatin1)) {
    return {
      status: 'encrypted',
      error: `'${filename}' is password-protected or encrypted. Unlock it before uploading.`,
      pageCount: 0,
      pages: [],
    };
  }

  const objects = indexObjects(rawLatin1);
  const objOffsets = new Map<number, number>();
  {
    const objPosRe = /(\d+)\s+\d+\s+obj\b/g;
    let m: RegExpExecArray | null;
    while ((m = objPosRe.exec(rawLatin1)) !== null) {
      objOffsets.set(Number(m[1]), m.index + m[0].length);
    }
  }

  // Traverse /Catalog -> /Pages -> /Kids in document order, falling back to scan order
  const orderedIds = traversePdfPageObjectIds(objects);
  const pageEntries: Array<{ objNum: number; body: string }> = [];
  if (orderedIds.length > 0) {
    for (const objNum of orderedIds) {
      const body = objects.get(objNum);
      if (body) pageEntries.push({ objNum, body });
    }
  } else {
    for (const [objNum, body] of objects.entries()) {
      if (/\/Type\s*\/Page\b(?!s)/i.test(body)) {
        pageEntries.push({ objNum, body });
      }
    }
  }

  // Fallback page count from /Pages /Count if /Page objects are packed in ObjStm
  const pagesCountMatch = rawLatin1.match(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/);
  const detectedPageCount =
    pageEntries.length > 0 ? pageEntries.length : Number(pagesCountMatch?.[1] || 0);

  if (detectedPageCount > MAX_CLIENT_PDF_PAGES) {
    return {
      status: 'error',
      error: `'${filename}' has ${detectedPageCount} pages, exceeding the 80-page limit.`,
      pageCount: detectedPageCount,
      pages: [],
    };
  }

  const rawPages: Array<{ pageNumber: number; text: string }> = [];

  if (pageEntries.length > 0) {
    for (let idx = 0; idx < pageEntries.length; idx++) {
      // Yield back to UI event loop on large documents
      if (idx > 0 && idx % 5 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }

      const { body } = pageEntries[idx];
      const singleContentMatch = body.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
      const arrayContentMatch = body.match(/\/Contents\s*\[([\s\S]*?)\]/);
      const refIds: number[] = [];

      if (arrayContentMatch) {
        const refRe = /(\d+)\s+\d+\s+R/g;
        let rm: RegExpExecArray | null;
        while ((rm = refRe.exec(arrayContentMatch[1])) !== null) {
          refIds.push(Number(rm[1]));
        }
      } else if (singleContentMatch) {
        refIds.push(Number(singleContentMatch[1]));
      }

      let combinedPageText = '';
      for (const refId of refIds) {
        const streamObj = objects.get(refId);
        const startOffset = objOffsets.get(refId);
        if (streamObj && startOffset !== undefined) {
          const decoded = await decodeStreamBody(streamObj, rawBytes, startOffset);
          const extracted = extractTextOperators(decoded);
          if (extracted) {
            combinedPageText += (combinedPageText ? '\n' : '') + extracted;
          }
        }
      }

      rawPages.push({
        pageNumber: idx + 1,
        text: combinedPageText,
      });
    }
  } else {
    // Fallback: inspect streams directly if object streams omitted /Type /Page
    let pageCounter = 0;
    for (const [objNum, body] of objects.entries()) {
      if (!body.includes('stream')) continue;
      const startOffset = objOffsets.get(objNum);
      if (startOffset === undefined) continue;
      const decoded = await decodeStreamBody(body, rawBytes, startOffset);
      if (decoded.includes('BT') && (decoded.includes('Tj') || decoded.includes('TJ'))) {
        pageCounter++;
        if (pageCounter > MAX_CLIENT_PDF_PAGES) break;
        rawPages.push({
          pageNumber: pageCounter,
          text: extractTextOperators(decoded),
        });
      }
    }
  }

  const pageCount = Math.max(detectedPageCount, rawPages.length);
  if (pageCount === 0) {
    return {
      status: 'error',
      error: `'${filename}' could not be parsed cleanly. Try starting the FastAPI backend for advanced pypdf extraction.`,
      pageCount: 0,
      pages: [],
    };
  }

  const cleanedPages = cleanExtractedPages(rawPages);
  const meaningfulChars = cleanedPages.reduce(
    (sum, p) => sum + p.text.replace(/[^A-Za-z0-9]/g, '').length,
    0
  );

  if (meaningfulChars < 40 || meaningfulChars / pageCount < 25) {
    return {
      status: 'scanned',
      error: `'${filename}' appears to be a scanned or image-based PDF (insufficient selectable text). Other digital PDFs in your batch can still be processed.`,
      pageCount,
      pages: cleanedPages,
    };
  }

  return {
    status: 'extracted',
    pageCount,
    pages: cleanedPages,
  };
}
