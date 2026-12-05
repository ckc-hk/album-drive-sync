import { AbortedError } from '../../shared/sleep';
import { PhotosApiError, createPhotosClient, isQuotaError } from '../photosClient';

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

/** 依序回傳預先排好的回應，並記下每次呼叫。 */
function fakeFetch(responses: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = responses.shift();
    if (!next) throw new Error(`沒有準備回應：${url}`);
    if (next instanceof Error) throw next; // 模擬網路中斷（fetch 直接失敗）
    return next;
  };
  return { calls, fetchImpl };
}

function client(responses: (Response | Error)[]) {
  const fake = fakeFetch(responses);
  const sleeps: number[] = [];
  const photos = createPhotosClient(async () => 'token-1', {
    fetch: fake.fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { photos, calls: fake.calls, sleeps };
}

describe('createPhotosClient', () => {
  it('建立相簿時帶 access token 與標題', async () => {
    const { photos, calls } = client([jsonResponse(200, { id: 'p1', title: '旅行' })]);

    await expect(photos.createAlbum('旅行')).resolves.toEqual({ id: 'p1', title: '旅行' });
    expect(calls[0]).toMatchObject({
      url: 'https://photoslibrary.googleapis.com/v1/albums',
      method: 'POST',
      body: { album: { title: '旅行' } },
    });
    expect(calls[0].headers.Authorization).toBe('Bearer token-1');
  });

  it('查不到相簿（404）時回傳 null', async () => {
    const { photos } = client([jsonResponse(404, { error: { message: 'not found' } })]);
    await expect(photos.getAlbum('gone')).resolves.toBeNull();
  });

  it('相簿 id 會做網址編碼', async () => {
    const { photos, calls } = client([jsonResponse(200, { id: 'a/b', title: 'x' })]);
    await photos.getAlbum('a/b');
    expect(calls[0].url).toBe('https://photoslibrary.googleapis.com/v1/albums/a%2Fb');
  });

  it('列出 App 建立的相簿時會跟著 nextPageToken 翻頁', async () => {
    const { photos, calls } = client([
      jsonResponse(200, { albums: [{ id: 'p1', title: 'A' }], nextPageToken: 'n2' }),
      jsonResponse(200, { albums: [{ id: 'p2', title: 'B' }] }),
    ]);

    await expect(photos.listAlbums()).resolves.toEqual([
      { id: 'p1', title: 'A' },
      { id: 'p2', title: 'B' },
    ]);
    expect(calls[0].url).toContain('excludeNonAppCreatedData=true');
    expect(calls[1].url).toContain('pageToken=n2');
  });

  it('沒有任何相簿時回傳空陣列', async () => {
    const { photos } = client([jsonResponse(200, {})]);
    await expect(photos.listAlbums()).resolves.toEqual([]);
  });

  it('batchCreate 把照片放進相簿，逐張回報成功或失敗', async () => {
    const { photos, calls } = client([
      jsonResponse(207, {
        newMediaItemResults: [
          { uploadToken: 't2', status: { code: 3, message: '格式不支援' } },
          { uploadToken: 't1', status: { message: 'Success' }, mediaItem: { id: 'm1' } },
        ],
      }),
    ]);

    const results = await photos.batchCreate('album-1', [
      { uploadToken: 't1', fileName: 'a.heic' },
      { uploadToken: 't2', fileName: 'b.png' },
    ]);

    expect(results).toEqual([
      { ok: true, mediaItemId: 'm1' },
      { ok: false, message: '格式不支援' },
    ]);
    expect(calls[0]).toMatchObject({
      url: 'https://photoslibrary.googleapis.com/v1/mediaItems:batchCreate',
      body: {
        albumId: 'album-1',
        newMediaItems: [
          { simpleMediaItem: { uploadToken: 't1', fileName: 'a.heic' } },
          { simpleMediaItem: { uploadToken: 't2', fileName: 'b.png' } },
        ],
      },
    });
  });

  it('回應裡缺少某張照片時視為失敗', async () => {
    const { photos } = client([jsonResponse(200, { newMediaItemResults: [] })]);
    const results = await photos.batchCreate('album-1', [{ uploadToken: 't1', fileName: 'a.jpg' }]);
    expect(results).toEqual([{ ok: false, message: expect.any(String) }]);
  });

  it('batchCreate 一次超過 50 張時拒絕', async () => {
    const { photos } = client([]);
    const items = Array.from({ length: 51 }, (_, i) => ({ uploadToken: `t${i}`, fileName: `${i}.jpg` }));
    await expect(photos.batchCreate('album-1', items)).rejects.toThrow('50');
  });

  it('429 時至少等 30 秒再重試', async () => {
    const { photos, sleeps } = client([
      jsonResponse(429, { error: { message: 'rate' } }),
      jsonResponse(200, { id: 'p1', title: 'A' }),
    ]);

    await expect(photos.createAlbum('A')).resolves.toEqual({ id: 'p1', title: 'A' });
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThanOrEqual(30_000);
  });

  it('5xx 會重試，重試用完仍失敗就拋出 PhotosApiError', async () => {
    const { photos, sleeps } = client([
      jsonResponse(503, {}),
      jsonResponse(503, {}),
      jsonResponse(503, { error: { message: 'down' } }),
    ]);

    const error = await photos.createAlbum('A').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PhotosApiError);
    expect((error as PhotosApiError).status).toBe(503);
    expect(sleeps).toHaveLength(2);
  });

  it('batchCreate 遇到 5xx 不重送（可能其實已建立）', async () => {
    const { photos, sleeps } = client([jsonResponse(500, {})]);
    await expect(photos.batchCreate('album-1', [{ uploadToken: 't1', fileName: 'a.jpg' }])).rejects.toBeInstanceOf(
      PhotosApiError,
    );
    expect(sleeps).toEqual([]);
  });

  it('等待重試時按停止，立刻以 AbortedError 結束（不必等 30 秒）', async () => {
    const controller = new AbortController();
    const fake = fakeFetch([jsonResponse(429, {})]);
    const photos = createPhotosClient(async () => 'token-1', { fetch: fake.fetchImpl, signal: controller.signal });

    const promise = photos.createAlbum('A');
    controller.abort();

    await expect(promise).rejects.toBeInstanceOf(AbortedError);
    expect(fake.calls).toHaveLength(1);
  });

  it('每送出一次請求（含重試）就通知一次，供估算每日用量', async () => {
    const fake = fakeFetch([jsonResponse(503, {}), jsonResponse(200, { id: 'p1', title: 'A' })]);
    const onRequest = jest.fn();
    const photos = createPhotosClient(async () => 'token-1', {
      fetch: fake.fetchImpl,
      sleep: async () => undefined,
      onRequest,
    });

    await photos.createAlbum('A');

    expect(onRequest).toHaveBeenCalledTimes(2);
  });

  it('網路中斷（fetch 失敗）時等一下重試，連 batchCreate 也重試', async () => {
    const { photos, calls, sleeps } = client([
      new TypeError('The network connection was lost.'),
      jsonResponse(200, { newMediaItemResults: [{ uploadToken: 't1', status: { code: 0 }, mediaItem: { id: 'm1' } }] }),
    ]);
    const results = await photos.batchCreate('album-1', [{ uploadToken: 't1', fileName: 'a.jpg' }]);
    expect(results).toEqual([{ ok: true, mediaItemId: 'm1' }]);
    expect(calls).toHaveLength(2);
    expect(sleeps).toHaveLength(1);
  });

  it('網路一直中斷，重試用完就拋出原本的錯誤', async () => {
    const lost = new TypeError('The network connection was lost.');
    const { photos, sleeps } = client([lost, lost, lost]);
    await expect(photos.getAlbum('a')).rejects.toBe(lost);
    expect(sleeps).toHaveLength(2);
  });

  it('4xx（429 以外）不重試', async () => {
    const { photos, sleeps } = client([jsonResponse(403, { error: { message: 'scope' } })]);
    await expect(photos.createAlbum('A')).rejects.toBeInstanceOf(PhotosApiError);
    expect(sleeps).toEqual([]);
  });
});

describe('isQuotaError', () => {
  it('只有 429 算超過配額', () => {
    expect(isQuotaError(new PhotosApiError(429, ''))).toBe(true);
    expect(isQuotaError(new PhotosApiError(500, ''))).toBe(false);
    expect(isQuotaError(new Error('x'))).toBe(false);
  });
});
