import { PyqPatternReport, PyqPatternReportMeta } from '@/types';
import { storage } from '@/services/storage/storage';

const IDB_NAME = 'anvil_exam_pyq_explorer_db';
const IDB_VERSION = 1;
const STORE_NAME = 'reports';
const META_KEY = 'anvil_exam_pyq_pattern_meta';

const memoryReports = new Map<string, PyqPatternReport>();

function toMeta(r: PyqPatternReport): PyqPatternReportMeta {
  return {
    id: r.id,
    title: r.title,
    subjectName: r.subjectName,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    papersCount: r.documents.length,
    questionsCount: r.summary.totalExtractedQuestions,
    aiAnalysisStatus: r.aiAnalysisStatus,
  };
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listPyqReportMeta(): Promise<PyqPatternReportMeta[]> {
  const raw = await storage.get<unknown>(META_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is PyqPatternReportMeta =>
      Boolean(item && typeof item === 'object' && typeof (item as PyqPatternReportMeta).id === 'string')
  );
}

import { createSerializedWriteQueue } from '@/utils/pyqReviewQueue';

const pyqWriteQueue = createSerializedWriteQueue();

export async function savePyqPatternReport(report: PyqPatternReport): Promise<PyqPatternReport> {
  // Never store raw PDF binaries inside persistent storage
  const cleanReport: PyqPatternReport = {
    ...report,
    documents: report.documents.map((doc) => ({
      ...doc,
      // Retain trimmed page count & metadata only once questions are extracted to stay lightweight
      pages: undefined,
    })),
  };

  memoryReports.set(cleanReport.id, cleanReport);

  return pyqWriteQueue.enqueue(async () => {
    const db = await openIdb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(cleanReport);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      db.close();
    } else {
      await storage.set(`anvil_exam_pyq_report_${cleanReport.id}`, cleanReport);
    }

    const existingMeta = await listPyqReportMeta();
    const nextMeta = [toMeta(cleanReport), ...existingMeta.filter((m) => m.id !== cleanReport.id)].slice(
      0,
      25
    );
    await storage.set(META_KEY, nextMeta);

    return cleanReport;
  });
}

export async function getPyqPatternReport(id: string): Promise<PyqPatternReport | null> {
  if (memoryReports.has(id)) {
    return memoryReports.get(id) || null;
  }

  const db = await openIdb();
  if (db) {
    const found = await new Promise<PyqPatternReport | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve((req.result as PyqPatternReport) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    db.close();
    if (found) {
      memoryReports.set(id, found);
      return found;
    }
  }

  const fallback = await storage.get<PyqPatternReport | null>(`anvil_exam_pyq_report_${id}`, null);
  if (fallback) memoryReports.set(id, fallback);
  return fallback;
}

export async function deletePyqPatternReport(id: string): Promise<void> {
  memoryReports.delete(id);
  const db = await openIdb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
  await storage.remove(`anvil_exam_pyq_report_${id}`);

  const existingMeta = await listPyqReportMeta();
  await storage.set(
    META_KEY,
    existingMeta.filter((m) => m.id !== id)
  );
}

export async function clearAllPyqPatternReports(): Promise<void> {
  const existingMeta = await listPyqReportMeta();
  for (const m of existingMeta) {
    memoryReports.delete(m.id);
    await storage.remove(`anvil_exam_pyq_report_${m.id}`);
  }
  const db = await openIdb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        // Reports of other accounts in this browser are in the same store
        for (const m of existingMeta) tx.objectStore(STORE_NAME).delete(m.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
  await storage.set(META_KEY, []);
}
