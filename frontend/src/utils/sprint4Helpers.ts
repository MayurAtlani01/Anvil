export const HIGHLIGHT_COLOR_BG_MAP: Record<string, string> = {
  yellow: 'rgba(250, 204, 21, 0.28)',
  green: 'rgba(53, 214, 162, 0.28)',
  blue: 'rgba(155, 124, 255, 0.28)',
  purple: 'rgba(168, 85, 247, 0.28)',
  pink: 'rgba(244, 114, 182, 0.28)',
};

export interface SyncableFlashcard {
  id: string;
  deckId?: string;
  nextReviewDate: string;
  interval: number;
  repetition: number;
  easeFactor: number;
}

export function mergeServerAndLocalFlashcards<T extends SyncableFlashcard>(
  serverCards: T[],
  localCards: T[],
  unsyncedLocalIds: Set<string> = new Set()
): T[] {
  const merged = new Map<string, T>();
  for (const card of serverCards) {
    if (card?.id) {
      merged.set(card.id, card);
    }
  }
  // Keep only genuinely unsynced local-only cards; never resurrect deleted server records
  for (const card of localCards) {
    if (card?.id && !merged.has(card.id) && unsyncedLocalIds.has(card.id)) {
      merged.set(card.id, card);
    }
  }
  return Array.from(merged.values());
}

export function selectDueFlashcardsForDeck<
  T extends { id: string; deckId?: string; nextReviewDate: string },
>(
  cards: T[],
  deckId?: string,
  nowIso: string = new Date().toISOString()
): T[] {
  return cards
    .filter((c) => (!deckId || c.deckId === deckId) && c.nextReviewDate <= nowIso)
    .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate));
}

export function createLatestRequestGuard() {
  let latestToken = 0;
  return {
    nextToken(): number {
      latestToken += 1;
      return latestToken;
    },
    isLatest(token: number): boolean {
      return token === latestToken;
    },
  };
}

export function isStorageQuotaError(message?: string | null): boolean {
  if (!message) return false;
  return /quota|QUOTA_BYTES|QuotaExceededError|storage full/i.test(message);
}

export function buildLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function chunkQuestionsForPyqAnalysis<T>(
  questions: T[],
  batchSize: number = 200,
  maxSupported: number = 600
): { batches: T[][]; truncatedCount: number } {
  const safeBatch = Math.max(1, Math.min(200, batchSize));
  const capped = questions.slice(0, maxSupported);
  const truncatedCount = Math.max(0, questions.length - capped.length);
  const batches: T[][] = [];
  for (let i = 0; i < capped.length; i += safeBatch) {
    batches.push(capped.slice(i, i + safeBatch));
  }
  return { batches, truncatedCount };
}

export function traversePdfPageObjectIds(objects: Map<number, string>): number[] {
  let rootPagesId: number | null = null;
  for (const [objNum, body] of objects.entries()) {
    if (/\/Type\s*\/Catalog\b/i.test(body)) {
      const m = body.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
      if (m) {
        rootPagesId = Number(m[1]);
        break;
      }
    }
  }
  if (rootPagesId === null) {
    for (const [objNum, body] of objects.entries()) {
      if (/\/Type\s*\/Pages\b/i.test(body) && !/\/Parent\b/i.test(body)) {
        rootPagesId = objNum;
        break;
      }
    }
  }
  if (rootPagesId === null) return [];

  const ordered: number[] = [];
  const visited = new Set<number>();

  const walk = (nodeId: number) => {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const body = objects.get(nodeId);
    if (!body) return;
    if (/\/Type\s*\/Page\b(?!s)/i.test(body)) {
      ordered.push(nodeId);
      return;
    }
    const kidsMatch = body.match(/\/Kids\s*\[([\s\S]*?)\]/);
    if (!kidsMatch) return;
    const refRe = /(\d+)\s+\d+\s+R/g;
    let rm: RegExpExecArray | null;
    while ((rm = refRe.exec(kidsMatch[1])) !== null) {
      walk(Number(rm[1]));
    }
  };

  walk(rootPagesId);
  return ordered;
}
