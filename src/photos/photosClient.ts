// Google Photos Library API 用戶端（只用得到 App 自己建立的相簿與照片）。
// https://developers.google.com/photos/library/guides/overview
//
// scope：photoslibrary.appendonly（建相簿、上傳）＋ photoslibrary.readonly.appcreateddata（查回 App 建的相簿）。

import { sleep as abortableSleep } from '../shared/sleep';

const API_BASE = 'https://photoslibrary.googleapis.com/v1';

/** mediaItems.batchCreate 一次最多 50 張 */
export const BATCH_CREATE_MAX_ITEMS = 50;

/** 官方建議：429 時至少等 30 秒再重試 */
const RATE_LIMIT_DELAY_MS = 30_000;
const SERVER_ERROR_DELAY_MS = 2_000;
/** 網路中斷（例如切到背景時連線被系統切斷）後等多久再試 */
const NETWORK_ERROR_DELAY_MS = 5_000;
const MAX_ATTEMPTS = 3;

export class PhotosApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Google 相簿 API 錯誤 ${status}${summarizeBody(body)}`);
    this.name = 'PhotosApiError';
  }
}

function summarizeBody(body: string): string {
  try {
    const message = (JSON.parse(body) as { error?: { message?: string } }).error?.message;
    return message ? `：${message}` : '';
  } catch {
    return '';
  }
}

/** 429 = 超過配額或請求太頻繁（每個專案每天 10,000 次請求） */
export function isQuotaError(error: unknown): boolean {
  return error instanceof PhotosApiError && error.status === 429;
}

export type PhotosAlbum = { readonly id: string; readonly title: string };
export type NewMediaItem = { readonly uploadToken: string; readonly fileName: string };
export type CreateResult =
  | { readonly ok: true; readonly mediaItemId: string }
  | { readonly ok: false; readonly message: string };

export type GetAccessToken = () => Promise<string>;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type PhotosClientOptions = {
  readonly fetch?: FetchLike;
  /** 測試用：取代等待 */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** 使用者按停止時中斷重試前的等待（以 AbortedError 結束） */
  readonly signal?: AbortSignal;
  /** 每送出一次請求（含重試）呼叫一次，用來估算每日用量 */
  readonly onRequest?: () => void;
};

function retryDelayMs(status: number, attempt: number, retryServerErrors: boolean): number | null {
  if (attempt >= MAX_ATTEMPTS) return null;
  if (status === 429) return RATE_LIMIT_DELAY_MS * 2 ** (attempt - 1);
  if (status >= 500 && retryServerErrors) return SERVER_ERROR_DELAY_MS * 2 ** (attempt - 1);
  return null;
}

type BatchCreateResponse = {
  newMediaItemResults?: {
    uploadToken?: string;
    status?: { code?: number; message?: string };
    mediaItem?: { id?: string };
  }[];
};

export function createPhotosClient(getAccessToken: GetAccessToken, options: PhotosClientOptions = {}) {
  const fetchImpl: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? abortableSleep;

  const wait = (ms: number) => sleep(ms, options.signal);

  /**
   * 送出請求；429／5xx 依官方建議等待後重試，網路中斷也等一下重試，其他錯誤直接拋出。
   * retryServerErrors=false：非冪等的請求（batchCreate）遇到 5xx 可能其實已成功，不重送。
   * 網路中斷則一律重試：batchCreate 若其實已成功，重送同一個 upload token 只會讓該項目回報失敗，
   * 下次重傳時 Google 對相同檔案只留一份，不會重複。
   */
  async function send(url: string, init: RequestInit = {}, retryServerErrors = true): Promise<Response> {
    for (let attempt = 1; ; attempt += 1) {
      const token = await getAccessToken();
      options.onRequest?.();
      let response: Response;
      try {
        response = await fetchImpl(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json; charset=UTF-8',
            ...(init.headers ?? {}),
          },
        });
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS) throw error;
        console.warn(`[photos] 網路錯誤，${NETWORK_ERROR_DELAY_MS / 1000} 秒後重試`, url, error);
        await wait(NETWORK_ERROR_DELAY_MS);
        continue;
      }
      if (response.ok) return response;

      const delay = retryDelayMs(response.status, attempt, retryServerErrors);
      if (delay !== null) {
        console.warn(`[photos] ${response.status}，${delay / 1000} 秒後重試`, url);
        await wait(delay);
        continue;
      }
      const body = await response.text();
      console.warn('[photos] request failed', response.status, url, body);
      throw new PhotosApiError(response.status, body);
    }
  }

  async function sendJson<T>(url: string, init: RequestInit = {}, retryServerErrors = true): Promise<T> {
    return (await (await send(url, init, retryServerErrors)).json()) as T;
  }

  const toAlbum = ({ id, title }: { id: string; title?: string }): PhotosAlbum => ({ id, title: title ?? '' });

  async function createAlbum(title: string): Promise<PhotosAlbum> {
    const created = await sendJson<{ id: string; title?: string }>(`${API_BASE}/albums`, {
      method: 'POST',
      body: JSON.stringify({ album: { title } }),
    });
    return toAlbum(created);
  }

  /** 相簿不存在（例如使用者在 Google 相簿刪掉了）時回傳 null。 */
  async function getAlbum(albumId: string): Promise<PhotosAlbum | null> {
    try {
      return toAlbum(await sendJson<{ id: string; title?: string }>(`${API_BASE}/albums/${encodeURIComponent(albumId)}`));
    } catch (error) {
      if (error instanceof PhotosApiError && error.status === 404) return null;
      throw error;
    }
  }

  /** App 建立的所有相簿。 */
  async function listAlbums(): Promise<PhotosAlbum[]> {
    const albums: PhotosAlbum[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ pageSize: '50', excludeNonAppCreatedData: 'true' });
      if (pageToken) params.set('pageToken', pageToken);
      const page = await sendJson<{ albums?: { id: string; title?: string }[]; nextPageToken?: string }>(
        `${API_BASE}/albums?${params.toString()}`,
      );
      albums.push(...(page.albums ?? []).map(toAlbum));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return albums;
  }

  /**
   * 把已上傳的檔案（upload token）建立成照片並放進相簿。
   * 回傳順序與 items 相同。同一使用者不要平行呼叫。
   */
  async function batchCreate(albumId: string, items: readonly NewMediaItem[]): Promise<CreateResult[]> {
    if (items.length > BATCH_CREATE_MAX_ITEMS) {
      throw new Error(`batchCreate 一次最多 ${BATCH_CREATE_MAX_ITEMS} 張（收到 ${items.length}）`);
    }
    if (items.length === 0) return [];
    const response = await sendJson<BatchCreateResponse>(`${API_BASE}/mediaItems:batchCreate`, {
      method: 'POST',
      body: JSON.stringify({
        albumId,
        newMediaItems: items.map(({ uploadToken, fileName }) => ({ simpleMediaItem: { uploadToken, fileName } })),
      }),
    }, false);

    const byToken = new Map((response.newMediaItemResults ?? []).map((result) => [result.uploadToken, result]));
    return items.map((item): CreateResult => {
      const result = byToken.get(item.uploadToken);
      if (!result) return { ok: false, message: 'Google 相簿沒有回報這張照片的結果' };
      const code = result.status?.code ?? 0;
      const id = result.mediaItem?.id;
      if (code !== 0 || !id) return { ok: false, message: result.status?.message ?? `建立照片失敗（代碼 ${code}）` };
      return { ok: true, mediaItemId: id };
    });
  }

  return { createAlbum, getAlbum, listAlbums, batchCreate };
}

export type PhotosClient = ReturnType<typeof createPhotosClient>;
