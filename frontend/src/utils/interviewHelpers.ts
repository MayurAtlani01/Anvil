export const ALLOWED_RESUME_EXTENSIONS = ['.pdf', '.txt', '.md', '.docx'] as const;
export const MAX_RESUME_FILE_BYTES = 10 * 1024 * 1024;

const ROUND_ID_ALIASES: Record<string, string> = {
  'round-dsa': 'round-dsa',
  dsa: 'round-dsa',
  'round-system-design': 'round-system_design',
  'round-system_design': 'round-system_design',
  system_design: 'round-system_design',
  'round-tech-depth': 'round-technical',
  'round-technical': 'round-technical',
  technical: 'round-technical',
  'round-behavioral': 'round-hr',
  'round-hr': 'round-hr',
  hr: 'round-hr',
};

export function canonicalizeRoundId(roundId?: string | null): string {
  const key = (roundId || '').trim().toLowerCase();
  if (!key) return 'round-dsa';
  if (ROUND_ID_ALIASES[key]) {
    return ROUND_ID_ALIASES[key];
  }
  const cleanCat = key.replace(/^round-/, '').replace(/-/g, '_');
  return `round-${cleanCat}`;
}

export function getDefaultLaunchTrackId(recommendedRounds?: string[] | null): string {
  if (recommendedRounds && recommendedRounds.length > 0 && recommendedRounds[0]?.trim()) {
    return canonicalizeRoundId(recommendedRounds[0]);
  }
  return 'round-dsa';
}

export function formatScoreLabel(score?: number | null): string {
  if (typeof score !== 'number' || Number.isNaN(score)) {
    return 'Unavailable';
  }
  return `${Math.round(score)}%`;
}

export function validateResumeFile(file: { name: string; size: number }): {
  valid: boolean;
  reason?: string;
} {
  const lower = (file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_RESUME_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasAllowedExt) {
    return {
      valid: false,
      reason: 'Unsupported file type. Upload a PDF, DOCX, TXT, or MD resume.',
    };
  }
  if (!file.size || file.size <= 0) {
    return { valid: false, reason: 'Selected resume file is empty.' };
  }
  if (file.size > MAX_RESUME_FILE_BYTES) {
    return { valid: false, reason: 'Resume file exceeds 10 MB limit.' };
  }
  return { valid: true };
}

export interface ReadableResumePayload {
  kind: 'text' | 'file';
  text: string;
}

export async function readResumeFileContent(file: {
  name: string;
  size: number;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}): Promise<ReadableResumePayload> {
  const check = validateResumeFile(file);
  if (!check.valid) {
    throw new Error(check.reason || 'Invalid resume file.');
  }

  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    const raw = (await file.text()).trim();
    if (raw.length < 5) {
      throw new Error('Resume file does not contain readable text.');
    }
    return { kind: 'text', text: raw };
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const raw = decoder.decode(bytes);
  // Filter printable chunks when client previewing; backend multipart extraction uses pypdf/DOCX XML
  const printableLines = raw
    .split(/[\r\n]+/)
    .map((line) => line.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 4 && !/^%PDF-|^xref$|^endobj$/.test(line));

  return {
    kind: 'file',
    text: printableLines.join('\n').slice(0, 12000),
  };
}
