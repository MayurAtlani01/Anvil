import {
  SyllabusChapter,
  SyllabusProgressSummary,
  SyllabusSubject,
  SyllabusTopic,
} from '@/types';

export function generateSyllabusId(prefix: 'sub' | 'ch' | 'top'): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return `${prefix}_${randomPart}`;
}

export function calculateChapterProgress(chapter: SyllabusChapter): SyllabusProgressSummary {
  const topics = Array.isArray(chapter.topics) ? chapter.topics : [];
  const total = topics.length;
  const completed = topics.filter((t) => Boolean(t.completed)).length;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, total, percentage };
}

export function calculateSubjectProgress(subject: SyllabusSubject): SyllabusProgressSummary {
  const chapters = Array.isArray(subject.chapters) ? subject.chapters : [];
  let completed = 0;
  let total = 0;

  for (const ch of chapters) {
    const chProg = calculateChapterProgress(ch);
    completed += chProg.completed;
    total += chProg.total;
  }

  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, total, percentage };
}

export function calculateOverallSyllabusProgress(
  subjects: SyllabusSubject[]
): SyllabusProgressSummary {
  const list = Array.isArray(subjects) ? subjects : [];
  let completed = 0;
  let total = 0;

  for (const sub of list) {
    const subProg = calculateSubjectProgress(sub);
    completed += subProg.completed;
    total += subProg.total;
  }

  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, total, percentage };
}

/**
 * Defensive normalizer for chrome.storage.local syllabus payloads.
 * Safely drops malformed entries and guarantees valid arrays/orders/timestamps.
 */
export function normalizeSyllabusSubjects(raw: unknown): SyllabusSubject[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  const validSubjects: SyllabusSubject[] = [];

  for (const rawSub of raw) {
    if (!rawSub || typeof rawSub !== 'object') continue;
    const sub = rawSub as Partial<SyllabusSubject>;
    const name = typeof sub.name === 'string' ? sub.name.trim() : '';
    if (!name) continue;

    const rawChapters = Array.isArray(sub.chapters) ? sub.chapters : [];
    const chapters: SyllabusChapter[] = [];

    rawChapters.forEach((rawCh, chIdx) => {
      if (!rawCh || typeof rawCh !== 'object') return;
      const ch = rawCh as Partial<SyllabusChapter>;
      const title = typeof ch.title === 'string' ? ch.title.trim() : '';
      if (!title) return;

      const rawTopics = Array.isArray(ch.topics) ? ch.topics : [];
      const topics: SyllabusTopic[] = [];

      rawTopics.forEach((rawTop, topIdx) => {
        if (!rawTop || typeof rawTop !== 'object') return;
        const top = rawTop as Partial<SyllabusTopic>;
        const topTitle = typeof top.title === 'string' ? top.title.trim() : '';
        if (!topTitle) return;

        topics.push({
          id: typeof top.id === 'string' && top.id ? top.id : generateSyllabusId('top'),
          title: topTitle,
          completed: Boolean(top.completed),
          completedAt: typeof top.completedAt === 'string' ? top.completedAt : undefined,
          order: typeof top.order === 'number' && Number.isFinite(top.order) ? top.order : topIdx,
          notes: typeof top.notes === 'string' ? top.notes : undefined,
        });
      });

      topics.sort((a, b) => a.order - b.order);

      chapters.push({
        id: typeof ch.id === 'string' && ch.id ? ch.id : generateSyllabusId('ch'),
        title,
        description: typeof ch.description === 'string' ? ch.description : undefined,
        order: typeof ch.order === 'number' && Number.isFinite(ch.order) ? ch.order : chIdx,
        topics,
        createdAt: typeof ch.createdAt === 'string' ? ch.createdAt : now,
        updatedAt: typeof ch.updatedAt === 'string' ? ch.updatedAt : now,
      });
    });

    chapters.sort((a, b) => a.order - b.order);

    validSubjects.push({
      id: typeof sub.id === 'string' && sub.id ? sub.id : generateSyllabusId('sub'),
      name,
      code: typeof sub.code === 'string' ? sub.code : undefined,
      description: typeof sub.description === 'string' ? sub.description : undefined,
      color: typeof sub.color === 'string' ? sub.color : undefined,
      chapters,
      createdAt: typeof sub.createdAt === 'string' ? sub.createdAt : now,
      updatedAt: typeof sub.updatedAt === 'string' ? sub.updatedAt : now,
    });
  }

  return validSubjects;
}
