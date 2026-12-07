import { openAsBlob, statSync } from 'node:fs';
import { basename } from 'node:path';

export const GOOGLE_METADATA_KEY = 'gphotos';

export type DueItem = { assetId: string; originalFileName: string };
export type DeleteResult = { assetId: string; success: boolean; error?: string };

export class Immich {
  private baseUrl: string;
  private apiKey: string;

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const isForm = body instanceof FormData;
    const response = await fetch(`${this.baseUrl}/api${path}`, {
      method,
      headers: { 'x-api-key': this.apiKey, ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`${method} ${path} failed: ${response.status} ${await response.text()}`);
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  async upload(file: string, deviceAssetId: string, takenAt: Date) {
    const form = new FormData();
    form.set('assetData', await openAsBlob(file), basename(file));
    form.set('deviceAssetId', deviceAssetId);
    form.set('deviceId', 'gphotos-sidecar');
    form.set('fileCreatedAt', takenAt.toISOString());
    form.set('fileModifiedAt', statSync(file).mtime.toISOString());
    return this.request<{ id: string; status: 'created' | 'duplicate' }>('POST', '/assets', form);
  }

  setGoogleId(assetId: string, googleId: string, url: string) {
    return this.request('PUT', '/assets/metadata', {
      items: [{ assetId, key: GOOGLE_METADATA_KEY, value: { id: googleId, url } }],
    });
  }

  async getGoogleId(assetId: string): Promise<string | null> {
    const items = await this.request<{ key: string; value: { id?: string } }[]>('GET', `/assets/${assetId}/metadata`);
    return items.find(({ key }) => key === GOOGLE_METADATA_KEY)?.value.id ?? null;
  }

  // Ids of live (not trashed) assets taken before/after a moment, across all pages.
  private async searchAll<T>(body: Record<string, unknown>) {
    const items: T[] = [];
    for (let page: number | null = 1; page; ) {
      const { assets } = await this.request<{ assets: { items: T[]; nextPage: string | null } }>('POST', '/search/metadata', {
        ...body,
        size: 1000,
        page,
      });
      items.push(...assets.items);
      page = assets.nextPage ? Number(assets.nextPage) : null;
    }
    return items;
  }

  async searchTaken(filter: { takenBefore?: Date; takenAfter?: Date }) {
    const items = await this.searchAll<{ id: string }>({
      takenBefore: filter.takenBefore?.toISOString(),
      takenAfter: filter.takenAfter?.toISOString(),
    });
    return items.map(({ id }) => id);
  }

  /** Every non-trashed asset with its taken date and original file size. */
  async assetSizes() {
    const items = await this.searchAll<{ id: string; fileCreatedAt: string; exifInfo?: { fileSizeInByte?: number } }>({
      withExif: true,
    });
    return items.map(({ id, fileCreatedAt, exifInfo }) => ({ id, takenAt: fileCreatedAt, bytes: exifInfo?.fileSizeInByte ?? 0 }));
  }

  trash(ids: string[]) {
    return this.request('DELETE', '/assets', { ids, force: false });
  }

  restore(ids: string[]) {
    return this.request('POST', '/trash/restore/assets', { ids });
  }

  dequeueCleanup(ids: string[]) {
    return this.request('DELETE', '/cleanup/queue', { ids });
  }

  getDue() {
    return this.request<{ items: DueItem[]; dryRun: boolean }>('GET', '/cleanup/queue?status=due');
  }

  reportResults(results: DeleteResult[]) {
    return this.request('POST', '/cleanup/queue/results', { results });
  }
}
