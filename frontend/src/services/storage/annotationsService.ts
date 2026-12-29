import { CreateAnnotationInput, AnnotationsService } from '../api/annotations';
import { Annotation } from '@/types';
import { storage } from './storage';
import { apiFetch } from '../api/apiClient';
import { normalizeHttpUrl, savedPageUrl, urlsMatchExact } from '@/utils/urlSafety';

const ANNOTATIONS_STORAGE_KEY = 'anvil_annotations_data';

export class StorageAnnotationsService implements AnnotationsService {
  private async getStored(): Promise<Annotation[]> {
    return await storage.get<Annotation[]>(ANNOTATIONS_STORAGE_KEY, []);
  }

  private async save(annotations: Annotation[]): Promise<void> {
    await storage.set(ANNOTATIONS_STORAGE_KEY, annotations);
  }

  async list(url?: string): Promise<Annotation[]> {
    const cleanUrl = url !== undefined ? normalizeHttpUrl(url) : undefined;
    const query = cleanUrl ? `?url=${encodeURIComponent(cleanUrl)}` : '';
    const apiData = await apiFetch<Annotation[]>(`/api/annotations${query}`);
    if (apiData !== null) {
      return apiData;
    }

    const list = await this.getStored();
    if (!cleanUrl) return list;
    return list.filter((a) => urlsMatchExact(a.url, cleanUrl));
  }

  async create(input: CreateAnnotationInput): Promise<Annotation> {
    const savedUrl = savedPageUrl(input.url);
    const normalizedInput = { ...input, url: savedUrl };
    const apiData = await apiFetch<Annotation>('/api/annotations', {
      method: 'POST',
      body: JSON.stringify(normalizedInput),
    });
    if (apiData !== null) {
      return apiData;
    }

    const list = await this.getStored();
    const newAnnotation: Annotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      url: savedUrl,
      text: input.text,
      noteId: input.noteId,
      color: input.color || 'yellow',
      createdAt: new Date().toISOString(),
      rangeInfo: input.rangeInfo,
    };

    list.unshift(newAnnotation);
    await this.save(list);
    return newAnnotation;
  }

  async remove(id: string): Promise<void> {
    await apiFetch(`/api/annotations/${id}`, { method: 'DELETE' });
    const list = await this.getStored();
    const filtered = list.filter((a) => a.id !== id);
    await this.save(filtered);
  }

  async clearForUrl(url: string): Promise<void> {
    const cleanUrl = normalizeHttpUrl(url);
    await apiFetch(`/api/annotations/clear?url=${encodeURIComponent(cleanUrl)}`, { method: 'DELETE' });
    const list = await this.getStored();
    const filtered = list.filter((a) => !urlsMatchExact(a.url, cleanUrl));
    await this.save(filtered);
  }
}
