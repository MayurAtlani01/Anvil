export async function fetchAllPaginated<T extends { id: string }>(
  fetchPage: (limit: number, offset: number) => Promise<T[]>,
  pageSize: number = 50,
  maxPages: number = 40
): Promise<T[]> {
  const safeLimit = Math.min(200, Math.max(1, pageSize));
  const seen = new Map<string, T>();

  for (let page = 0; page < maxPages; page++) {
    const batch = await fetchPage(safeLimit, page * safeLimit);
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const item of batch) {
      if (item && item.id) {
        seen.set(item.id, item);
      }
    }
    if (batch.length < safeLimit) break;
  }

  return Array.from(seen.values());
}

export function buildResourceMetadataPatch(input: {
  examYearInput: string;
  universityInput: string;
  chaptersInput: string;
  metadataConfirmed?: boolean;
}) {
  const yearTrimmed = input.examYearInput.trim();
  const uniTrimmed = input.universityInput.trim();
  return {
    examYear: yearTrimmed ? Number(yearTrimmed) : null,
    university: uniTrimmed || null,
    extractedChapters: input.chaptersInput
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean),
    metadataConfirmed: input.metadataConfirmed ?? true,
  };
}

export async function runMappingThenEvaluate(
  saveMappings: () => Promise<boolean>,
  evaluateAttempt: () => Promise<void>
): Promise<boolean> {
  const saved = await saveMappings();
  if (!saved) {
    return false;
  }
  await evaluateAttempt();
  return true;
}

export function clearSubjectFromCachedEntities<
  R extends { id: string; subjectId?: string | null },
  E extends { id: string; subjectId?: string | null },
>(
  resources: R[],
  exams: E[],
  deletedSubjectId: string
): { resources: R[]; exams: E[] } {
  return {
    resources: resources.map((r) =>
      r.subjectId === deletedSubjectId ? { ...r, subjectId: null } : r
    ),
    exams: exams.map((e) =>
      e.subjectId === deletedSubjectId ? { ...e, subjectId: null } : e
    ),
  };
}

export function validateClientPdfSize(
  file: { name: string; size: number },
  maxMb: number = 25
): { valid: boolean; error?: string } {
  const maxBytes = Math.max(1, maxMb) * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `"${file.name}" exceeds the ${maxMb} MB PDF upload limit.`,
    };
  }
  return { valid: true };
}

export const SETTINGS_AUTH_GUIDANCE =
  'Exam Studio subjects, uploaded PDFs, mock exams, and evaluations belong strictly to your authenticated user account and active workspace. Sign in with the same account to access your workspace across sessions.';
