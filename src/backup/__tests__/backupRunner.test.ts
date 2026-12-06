import { PhotosApiError } from '../../photos/photosClient';
import { AbortedError } from '../../shared/sleep';
import type { AssetInfoLike } from '../backupItems';
import type { PendingUpload } from '../backupRecords';
import { type BackupDeps, type BackupProgress, type PreparedAsset, runBackup } from '../backupRunner';

type FakeAlbum = { id: string; title: string; items: string[] };

/** 記憶體裡的假 Google 相簿 + 假 iPhone 相簿 + 假上傳 + 假本機紀錄。 */
function createFakes(options: {
  /** 相簿裡的照片 id（依拍攝時間） */
  albumAssets: Record<string, string[]>;
  /** 相簿裡的影片 id（拍攝時間在照片之後） */
  albumVideos?: Record<string, string[]>;
  /** 是 Live Photo 的照片 id */
  livePhotos?: string[];
  /** 項目 key → 檔案大小（預設 1） */
  sizes?: Record<string, number>;
  failPrepare?: string[];
  failUpload?: string[];
  /** 第一次上傳失敗（網路錯誤），重試就成功 */
  failUploadOnce?: string[];
  failCreate?: string[];
  existingAlbums?: FakeAlbum[];
}) {
  const photosAlbums: FakeAlbum[] = [...(options.existingAlbums ?? [])];
  let nextId = 1;
  const tokens = new Map<string, string>(); // upload token → asset id
  const cleaned: string[] = [];
  const uploadCalls: string[] = [];
  const batchCreateSizes: number[] = [];
  const links = new Map<string, string>();
  const uploaded = new Map<string, Set<string>>();
  const pendingUploads = new Map<string, Map<string, PendingUpload>>();
  const sleeps: number[] = [];
  const failedOnce = new Set<string>();
  const clock = { now: 1_000_000 };
  /** 假的計時器：測試自己呼叫 tick() 觸發 */
  const timers = new Set<() => void>();
  const tick = () => [...timers].forEach((fn) => fn());

  const listAssets = (albumId: string): AssetInfoLike[] => [
    ...(options.albumAssets[albumId] ?? []).map((id) => ({
      id,
      mediaType: 'image',
      isLivePhoto: options.livePhotos?.includes(id) ?? false,
    })),
    ...(options.albumVideos?.[albumId] ?? []).map((id) => ({ id, mediaType: 'video', isLivePhoto: false })),
  ].map((asset, index) => ({ ...asset, creationTime: index }));

  const deps: BackupDeps = {
    batchSize: 2,
    maxBatchBytes: 1000,
    includeVideos: true,
    freeDiskBytes: () => Number.MAX_SAFE_INTEGER,
    minFreeBytes: 0,
    getAccessToken: async () => 'token',
    now: () => clock.now,
    stallTimeoutMs: 120_000,
    startTimer: (fn) => {
      timers.add(fn);
      return () => timers.delete(fn);
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    photos: {
      async createAlbum(title) {
        const album = { id: `p${nextId++}`, title, items: [] };
        photosAlbums.push(album);
        return { id: album.id, title };
      },
      async getAlbum(id) {
        const album = photosAlbums.find((a) => a.id === id);
        return album ? { id: album.id, title: album.title } : null;
      },
      async listAlbums() {
        return photosAlbums.map(({ id, title }) => ({ id, title }));
      },
      async batchCreate(albumId, items) {
        batchCreateSizes.push(items.length);
        const album = photosAlbums.find((a) => a.id === albumId)!;
        return items.map((item) => {
          const assetId = tokens.get(item.uploadToken)!;
          if (options.failCreate?.includes(assetId)) return { ok: false as const, message: '格式不支援' };
          album.items.push(assetId);
          return { ok: true as const, mediaItemId: `m-${assetId}` };
        });
      },
    },
    media: {
      async listAssets(albumId, onListed) {
        const assets = listAssets(albumId);
        onListed?.(assets.length);
        return assets;
      },
      async prepare(item): Promise<PreparedAsset> {
        const { key } = item;
        if (options.failPrepare?.includes(key)) throw new Error(`無法讀取 ${key}`);
        const isVideo = item.kind !== 'photo';
        return {
          assetId: key,
          localUri: `file:///cache/${key}`,
          name: `${item.assetId}.${isVideo ? 'mov' : 'jpg'}`,
          mimeType: isVideo ? 'video/quicktime' : 'image/jpeg',
          size: options.sizes?.[key] ?? 1,
          cleanup: () => cleaned.push(key),
        };
      },
    },
    uploader: {
      async upload(prepared) {
        uploadCalls.push(prepared.assetId);
        if (options.failUpload?.includes(prepared.assetId)) throw new Error('網路錯誤');
        if (options.failUploadOnce?.includes(prepared.assetId) && !failedOnce.has(prepared.assetId)) {
          failedOnce.add(prepared.assetId);
          throw new Error('網路中斷');
        }
        const token = `t-${prepared.assetId}-${tokens.size}`;
        tokens.set(token, prepared.assetId);
        return { uploadToken: token };
      },
    },
    records: {
      async allAlbumLinks() {
        return new Map(links);
      },
      async saveAlbumLink(albumId, photosAlbumId) {
        if (links.get(albumId) !== photosAlbumId) uploaded.delete(albumId);
        links.set(albumId, photosAlbumId);
      },
      async uploadedAssetIds(albumId) {
        return new Set(uploaded.get(albumId) ?? []);
      },
      async markUploaded(albumId, assetId) {
        uploaded.set(albumId, new Set([...(uploaded.get(albumId) ?? []), assetId]));
      },
      async savePendingUploads(albumId, items) {
        const map = new Map(pendingUploads.get(albumId) ?? []);
        items.forEach((item) => map.set(item.assetId, item));
        pendingUploads.set(albumId, map);
      },
      async pendingUploads(albumId) {
        return [...(pendingUploads.get(albumId)?.values() ?? [])];
      },
      async removePendingUploads(albumId, assetIds) {
        const map = new Map(pendingUploads.get(albumId) ?? []);
        assetIds.forEach((id) => map.delete(id));
        pendingUploads.set(albumId, map);
      },
    },
  };

  return {
    deps,
    photosAlbums,
    cleaned,
    uploadCalls,
    batchCreateSizes,
    links,
    uploaded,
    pendingUploads,
    sleeps,
    clock,
    tick,
    timers,
  };
}

const albumA = { id: 'A', title: '旅行' };
const albumB = { id: 'B', title: '家人' };

describe('runBackup', () => {
  it('為每個 iPhone 相簿建立同名的 Google 相簿並放入全部照片', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'], B: ['b1'] } });

    const summary = await runBackup([albumA, albumB], fakes.deps);

    expect(summary).toMatchObject({ uploaded: 4, alreadyBackedUp: 0, failed: [], cancelled: false, stoppedReason: null });
    expect(fakes.photosAlbums.map((a) => [a.title, a.items])).toEqual([
      ['旅行', ['a1', 'a2', 'a3']],
      ['家人', ['b1']],
    ]);
  });

  it('影片與照片一起依拍攝時間備份', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] }, albumVideos: { A: ['v1'] } });

    const summary = await runBackup([albumA], fakes.deps);

    expect(summary).toMatchObject({ uploaded: 2, skippedVideos: 0, failed: [] });
    expect(fakes.photosAlbums[0].items).toEqual(['a1', 'v1']);
  });

  it('關閉「包含影片」時略過一般影片並回報數量', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'], B: ['b1'] }, albumVideos: { A: ['v1', 'v2'], B: ['v3'] } });

    const summary = await runBackup([albumA, albumB], { ...fakes.deps, includeVideos: false });

    expect(summary).toMatchObject({ uploaded: 2, skippedVideos: 3 });
    expect(fakes.uploadCalls).toEqual(['a1', 'b1']);
  });

  it('Live Photo 上傳照片與短片兩個項目，短片以 #live 記錄、不重複上傳', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] }, livePhotos: ['a1'] });
    const deps = { ...fakes.deps, includeVideos: false };

    const first = await runBackup([albumA], deps);
    fakes.uploadCalls.length = 0;
    const second = await runBackup([albumA], deps);

    expect(first).toMatchObject({ uploaded: 3, skippedVideos: 0 });
    expect(fakes.photosAlbums[0].items).toEqual(['a1', 'a1#live', 'a2']);
    expect(fakes.uploaded.get('A')).toEqual(new Set(['a1', 'a1#live', 'a2']));
    expect(second).toMatchObject({ uploaded: 0, alreadyBackedUp: 3 });
    expect(fakes.uploadCalls).toEqual([]);
  });

  it('一批的總大小到上限就先送出，不必湊滿張數', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'] }, sizes: { a1: 600, a2: 600, a3: 10 } });

    const summary = await runBackup([albumA], { ...fakes.deps, batchSize: 10, maxBatchBytes: 1000 });

    expect(summary.uploaded).toBe(3);
    expect(fakes.batchCreateSizes).toEqual([2, 1]);
  });

  it('儲存空間不足時先送出手上這批，仍不足就停止並說明原因（其餘不算失敗）', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'] } });
    let free = 100;
    const deps: BackupDeps = {
      ...fakes.deps,
      batchSize: 10,
      minFreeBytes: 50,
      freeDiskBytes: () => free,
      media: {
        ...fakes.deps.media,
        prepare: async (item) => {
          free -= 30; // 複製到暫存後空間變少，上傳完清掉也不會回升（例如其他 App 佔用）
          return fakes.deps.media.prepare(item);
        },
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary).toMatchObject({ uploaded: 2, failed: [] });
    expect(summary.stoppedReason).toContain('儲存空間不足');
    expect(fakes.uploadCalls).toEqual(['a1', 'a2']);
  });

  it('讀不到剩餘空間時照常備份', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });

    const summary = await runBackup([albumA], {
      ...fakes.deps,
      minFreeBytes: 50,
      freeDiskBytes: () => {
        throw new Error('x');
      },
    });

    expect(summary).toMatchObject({ uploaded: 1, stoppedReason: null });
  });

  it('上傳中按停止：取消傳到一半的（不算失敗），已傳完的照樣放進相簿', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    const controller = new AbortController();
    const upload = fakes.deps.uploader.upload;
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: async (prepared, token, options) => {
          if (prepared.assetId === 'a1') return upload(prepared, token, options);
          await new Promise((resolve) => setTimeout(resolve, 0)); // a1 先傳完，才按停止
          controller.abort();
          expect(options?.signal?.aborted).toBe(true);
          throw new Error('AbortError');
        },
      },
    };

    const summary = await runBackup([albumA], deps, { signal: controller.signal });

    expect(summary).toMatchObject({ cancelled: true, uploaded: 1, failed: [] });
    expect(fakes.photosAlbums[0].items).toEqual(['a1']);
    expect(fakes.cleaned.sort()).toEqual(['a1', 'a2']);
  });

  it('上傳時回報這一批的 bytes 進度', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] }, sizes: { a1: 400 } });
    const progress: BackupProgress[] = [];
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: async (prepared, token, options) => {
          options?.onProgress?.(200);
          return fakes.deps.uploader.upload(prepared, token, options);
        },
      },
    };

    await runBackup([albumA], deps, { onProgress: (p) => progress.push(p) });

    expect(progress).toContainEqual(
      expect.objectContaining({ phase: 'uploading', batchBytesSent: 200, batchBytesTotal: 400 }),
    );
    expect(progress.at(-1)).toMatchObject({ phase: 'done', batchBytesSent: 0, batchBytesTotal: 0 });
  });

  it('回報目前在做哪一步：確認相簿、準備第幾個、上傳、放進相簿', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] }, albumVideos: { A: ['v1'] } });
    const progress: BackupProgress[] = [];

    await runBackup([albumA], fakes.deps, { onProgress: (p) => progress.push(p) });

    const phases = progress.map((p) => p.phase).filter((phase, i, all) => phase !== all[i - 1]);
    expect(phases).toEqual(['album', 'listing', 'preparing', 'uploading', 'adding', 'done']);
    expect(progress).toContainEqual(expect.objectContaining({ phase: 'preparing', batchItems: 1, currentKind: 'photo' }));
    expect(progress).toContainEqual(expect.objectContaining({ phase: 'preparing', batchItems: 2, currentKind: 'video' }));
    expect(progress).toContainEqual(expect.objectContaining({ phase: 'uploading', batchItems: 2 }));
    expect(progress).toContainEqual(expect.objectContaining({ phase: 'adding', batchItems: 2 }));
  });

  it('同一步驟開始的時間：換步驟或上傳有進度時更新（畫面顯示多久沒有進度）', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] }, sizes: { a1: 400 } });
    const progress: BackupProgress[] = [];
    let now = 0;
    const deps: BackupDeps = {
      ...fakes.deps,
      now: () => (now += 1000),
      uploader: {
        upload: async (prepared, token, options) => {
          options?.onProgress?.(100);
          options?.onProgress?.(300);
          return fakes.deps.uploader.upload(prepared, token, options);
        },
      },
    };

    await runBackup([albumA], deps, { onProgress: (p) => progress.push(p) });

    const uploading = progress.filter((p) => p.phase === 'uploading');
    expect(uploading.length).toBeGreaterThan(1);
    const bytesChanged = uploading.filter((p, i) => i > 0 && p.batchBytesSent !== uploading[i - 1].batchBytesSent);
    expect(bytesChanged.length).toBeGreaterThan(0);
    bytesChanged.forEach((p) => {
      const before = uploading[uploading.indexOf(p) - 1];
      expect(p.stepStartedAt).toBeGreaterThan(before.stepStartedAt);
    });
    const adding = progress.find((p) => p.phase === 'adding');
    expect(adding?.stepStartedAt).toBeGreaterThan(uploading[0].stepStartedAt);
  });

  /** 讓時間每 10 秒前進一次並觸發計時器，共 steps 次（像 App 在前景時的計時器） */
  async function advance(fakes: ReturnType<typeof createFakes>, steps: number, stepMs = 10_000) {
    for (let i = 0; i < steps; i += 1) {
      await Promise.resolve();
      fakes.clock.now += stepMs;
      fakes.tick();
    }
  }

  it('上傳卡住（前景超過 2 分鐘沒有進度）時取消並重傳一次', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    let hung = false;
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: (prepared, token, options) => {
          if (prepared.assetId === 'a2' && !hung) {
            hung = true;
            void advance(fakes, 13);
            return new Promise(() => undefined); // 永遠不回應，也不理會取消
          }
          return fakes.deps.uploader.upload(prepared, token, options);
        },
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary).toMatchObject({ uploaded: 2, failed: [], cancelled: false });
    expect(fakes.photosAlbums[0].items).toEqual(['a1', 'a2']);
    expect(fakes.timers.size).toBe(0); // 計時器有停掉
  });

  it('重傳後仍卡住就記為失敗，下次再傳', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: () => {
          void advance(fakes, 13);
          return new Promise(() => undefined);
        },
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary.failed).toEqual([{ albumTitle: '旅行', assetId: 'a1', message: expect.stringContaining('卡住') }]);
  });

  it('從背景回來（計時器停過很久）不算卡住', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: (prepared, token, options) =>
          new Promise((resolve, reject) => {
            void (async () => {
              await advance(fakes, 1, 600_000); // 在背景 10 分鐘，回來時計時器才跑
              await advance(fakes, 3);
              fakes.deps.uploader.upload(prepared, token, options).then(resolve, reject);
            })();
          }),
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary).toMatchObject({ uploaded: 1, failed: [] });
    expect(fakes.uploadCalls).toEqual(['a1']);
  });

  it('按停止時，就算上傳不理會取消也會結束', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    const controller = new AbortController();
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: (prepared, token, options) => {
          if (prepared.assetId === 'a2') {
            queueMicrotask(() => controller.abort());
            return new Promise(() => undefined);
          }
          return fakes.deps.uploader.upload(prepared, token, options);
        },
      },
    };

    const summary = await runBackup([albumA], deps, { signal: controller.signal });

    expect(summary).toMatchObject({ cancelled: true, uploaded: 1, failed: [] });
    expect(fakes.photosAlbums[0].items).toEqual(['a1']);
  });

  it('再跑一次時不重複上傳，也不重建相簿', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    await runBackup([albumA], fakes.deps);
    fakes.uploadCalls.length = 0;

    const summary = await runBackup([albumA], fakes.deps);

    expect(summary).toMatchObject({ uploaded: 0, alreadyBackedUp: 2 });
    expect(fakes.uploadCalls).toEqual([]);
    expect(fakes.photosAlbums).toHaveLength(1);
  });

  it('新增的照片才上傳', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    await runBackup([albumA], fakes.deps);
    fakes.uploadCalls.length = 0;

    const summary = await runBackup([albumA], {
      ...fakes.deps,
      media: {
        ...fakes.deps.media,
        listAssets: async () => ['a1', 'a2'].map((id, index) => ({ id, mediaType: 'image', creationTime: index, isLivePhoto: false })),
      },
    });

    expect(summary.uploaded).toBe(1);
    expect(fakes.uploadCalls).toEqual(['a2']);
  });

  it('iPhone 相簿改名後仍沿用原本的 Google 相簿（用對應紀錄找）', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    await runBackup([albumA], fakes.deps);

    await runBackup([{ id: 'A', title: '旅行 2024' }], fakes.deps);

    expect(fakes.photosAlbums).toHaveLength(1);
  });

  it('同名的 iPhone 相簿各自建一本 Google 相簿', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'], C: ['c1'] } });

    await runBackup([albumA, { id: 'C', title: '旅行' }], fakes.deps);

    expect(fakes.photosAlbums.map((a) => [a.title, a.items])).toEqual([
      ['旅行', ['a1']],
      ['旅行', ['c1']],
    ]);
  });

  it('Google 相簿被使用者刪掉時重建，並重新上傳該相簿全部照片', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    await runBackup([albumA], fakes.deps);
    fakes.photosAlbums.length = 0;
    fakes.uploadCalls.length = 0;

    const summary = await runBackup([albumA], fakes.deps);

    expect(summary).toMatchObject({ uploaded: 2, alreadyBackedUp: 0 });
    expect(fakes.photosAlbums.map((a) => a.items)).toEqual([['a1', 'a2']]);
  });

  it('本機紀錄不見時（重裝 App），沿用 App 先前建立的唯一同名相簿', async () => {
    const fakes = createFakes({
      albumAssets: { A: ['a1'] },
      existingAlbums: [{ id: 'old', title: '旅行', items: [] }],
    });

    await runBackup([albumA], fakes.deps);

    expect(fakes.photosAlbums).toHaveLength(1);
    expect(fakes.links.get('A')).toBe('old');
  });

  it('單張失敗不影響其他照片，並回報失敗原因', async () => {
    const fakes = createFakes({
      albumAssets: { A: ['a1', 'a2', 'a3', 'a4'] },
      failPrepare: ['a1'],
      failUpload: ['a3'],
      failCreate: ['a4'],
    });

    const summary = await runBackup([albumA], fakes.deps);

    expect(summary.uploaded).toBe(1);
    expect(summary.failed.map((f) => [f.assetId, f.albumTitle, f.message])).toEqual([
      ['a1', '旅行', '無法讀取 a1'],
      ['a3', '旅行', '網路錯誤'],
      ['a4', '旅行', '格式不支援'],
    ]);
  });

  it('上傳後一律清掉暫存檔（成功或失敗）', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] }, failUpload: ['a2'] });

    await runBackup([albumA], fakes.deps);

    expect(fakes.cleaned.sort()).toEqual(['a1', 'a2']);
  });

  it('成功的照片寫入本機紀錄', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });

    await runBackup([albumA], fakes.deps);

    expect([...(fakes.uploaded.get('A') ?? [])]).toEqual(['a1']);
  });

  it('batchCreate 每次最多 50 張', async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `a${i}`);
    const fakes = createFakes({ albumAssets: { A: ids } });

    const summary = await runBackup([albumA], { ...fakes.deps, batchSize: 60 });

    expect(summary.uploaded).toBe(60);
    expect(fakes.batchCreateSizes).toEqual([50, 10]);
  });

  it('batchCreate 整批失敗時，這批照片都記為失敗', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      photos: {
        ...fakes.deps.photos,
        batchCreate: async () => {
          throw new PhotosApiError(500, '');
        },
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary.uploaded).toBe(0);
    expect(summary.failed.map((f) => f.assetId)).toEqual(['a1', 'a2']);
  });

  it('超過 Google 每日配額（429）時停止整個備份並說明原因', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'], B: ['b1'] } });
    const upload = fakes.deps.uploader.upload;
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: async (prepared, token) => {
          if (prepared.assetId === 'a2') throw new PhotosApiError(429, '');
          return upload(prepared, token);
        },
      },
    };

    const summary = await runBackup([albumA, albumB], deps);

    expect(summary.stoppedReason).toMatch(/上限/);
    expect(summary.failed).toEqual([]);
    // a1 同批已上傳完成：token 存著，下次開始先放進相簿（不再送注定被拒的請求）
    expect(summary.uploaded).toBe(0);
    expect([...(fakes.pendingUploads.get('A')?.keys() ?? [])]).toEqual(['a1']);
    expect(fakes.uploadCalls).not.toContain('a3');
    expect(fakes.uploadCalls).not.toContain('b1');
  });

  it('batchCreate 遇到配額上限時停止，這批不算失敗', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      photos: {
        ...fakes.deps.photos,
        batchCreate: async () => {
          throw new PhotosApiError(429, '');
        },
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary).toMatchObject({ uploaded: 0, failed: [] });
    expect(summary.stoppedReason).not.toBeNull();
    expect(fakes.uploadCalls).toEqual(['a1', 'a2']);
  });

  it('取得 access token 失敗時暫存檔照樣清掉', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      getAccessToken: async () => {
        throw new Error('登入過期');
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary.failed).toEqual([{ albumTitle: '旅行', assetId: null, message: '登入過期' }]);
    expect(fakes.cleaned).toEqual(['a1']);
  });

  it('準備階段按停止：不再上傳，暫存檔清掉，不算失敗', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3', 'a4'] } });
    const controller = new AbortController();
    const prepare = fakes.deps.media.prepare;
    const deps: BackupDeps = {
      ...fakes.deps,
      batchSize: 4,
      media: {
        ...fakes.deps.media,
        prepare: async (item) => {
          const prepared = await prepare(item);
          if (item.key === 'a2') controller.abort();
          return prepared;
        },
      },
    };

    const summary = await runBackup([albumA], deps, { signal: controller.signal });

    expect(summary).toMatchObject({ cancelled: true, uploaded: 0, failed: [] });
    expect(fakes.uploadCalls).toEqual([]);
    expect(fakes.cleaned.sort()).toEqual(['a1', 'a2']);
  });

  it('寫本機紀錄失敗不影響上傳結果，暫存檔照樣清掉', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      records: {
        ...fakes.deps.records,
        markUploaded: async () => {
          throw new Error('database is locked');
        },
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary).toMatchObject({ uploaded: 2, failed: [] });
    expect(fakes.cleaned.sort()).toEqual(['a1', 'a2']);
  });

  it('某個相簿整個讀不到時記為失敗，繼續下一個相簿', async () => {
    const fakes = createFakes({ albumAssets: { B: ['b1'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      media: {
        ...fakes.deps.media,
        listAssets: async (albumId) => {
          if (albumId === 'A') throw new Error('相簿不存在');
          return fakes.deps.media.listAssets(albumId);
        },
      },
    };

    const summary = await runBackup([albumA, albumB], deps);

    expect(summary.uploaded).toBe(1);
    expect(summary.failed).toEqual([{ albumTitle: '旅行', assetId: null, message: '相簿不存在' }]);
  });

  it('取消後不再開始下一批，已完成的保留', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3', 'a4', 'a5'] } });
    const controller = new AbortController();

    const summary = await runBackup([albumA], fakes.deps, {
      signal: controller.signal,
      onProgress: (p) => {
        if (p.uploaded === 2) controller.abort();
      },
    });

    expect(summary.cancelled).toBe(true);
    expect(summary.uploaded).toBe(2);
    expect(fakes.uploadCalls).toEqual(['a1', 'a2']);
  });

  it('回報進度：目前相簿、該相簿待傳數與已完成數', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'] } });
    const progress: BackupProgress[] = [];

    await runBackup([albumA], fakes.deps, { onProgress: (p) => progress.push(p) });

    expect(progress[progress.length - 1]).toMatchObject({
      albumTitle: '旅行',
      albumIndex: 0,
      albumCount: 1,
      albumPending: 3,
      albumDone: 3,
      uploaded: 3,
      failed: 0,
    });
  });

  describe('上傳失敗自動重試', () => {
    it('網路錯誤時等一下自動重試一次，成功就不算失敗', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] }, failUploadOnce: ['a2'] });

      const summary = await runBackup([albumA], fakes.deps);

      expect(summary).toMatchObject({ uploaded: 2, failed: [] });
      expect(fakes.uploadCalls).toEqual(['a1', 'a2', 'a2']);
      expect(fakes.sleeps).toEqual([2000]);
    });

    it('Google 回 429 時至少等 30 秒再試', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1'] } });
      let calls = 0;
      const upload = fakes.deps.uploader.upload;
      const deps: BackupDeps = {
        ...fakes.deps,
        uploader: {
          upload: async (prepared, token) => {
            calls += 1;
            if (calls === 1) throw new PhotosApiError(429, '');
            return upload(prepared, token);
          },
        },
      };

      const summary = await runBackup([albumA], deps);

      expect(summary).toMatchObject({ uploaded: 1, failed: [], stoppedReason: null });
      expect(fakes.sleeps[0]).toBeGreaterThanOrEqual(30_000);
    });

    it('重試輪取 access token 失敗時，第一輪已上傳的照片照樣放進相簿', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] }, failUploadOnce: ['a2'] });
      let tokenCalls = 0;
      const deps: BackupDeps = {
        ...fakes.deps,
        getAccessToken: async () => {
          tokenCalls += 1;
          if (tokenCalls === 2) throw new Error('沒有網路');
          return 'token';
        },
      };

      const summary = await runBackup([albumA], deps);

      expect(summary.uploaded).toBe(1);
      expect(summary.failed).toEqual([{ albumTitle: '旅行', assetId: 'a2', message: '沒有網路' }]);
      expect(fakes.cleaned.sort()).toEqual(['a1', 'a2']);
    });

    it('4xx（429 以外）不重試', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1'] } });
      const deps: BackupDeps = {
        ...fakes.deps,
        uploader: {
          upload: async () => {
            throw new PhotosApiError(400, '');
          },
        },
      };

      const summary = await runBackup([albumA], deps);

      expect(summary.failed.map((f) => f.assetId)).toEqual(['a1']);
      expect(fakes.sleeps).toEqual([]);
    });

    it('重試前的等待中按停止：不算失敗，暫存檔照樣清掉', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] }, failUploadOnce: ['a2'] });
      const controller = new AbortController();
      const deps: BackupDeps = {
        ...fakes.deps,
        sleep: async () => {
          controller.abort();
          throw new AbortedError();
        },
      };

      const summary = await runBackup([albumA], deps, { signal: controller.signal });

      expect(summary).toMatchObject({ cancelled: true, uploaded: 1, failed: [] });
      expect(fakes.cleaned.sort()).toEqual(['a1', 'a2']);
    });
  });

  describe('沒放進相簿的照片留到下次（upload token 存本機）', () => {
    const quotaOnBatchCreate = (deps: BackupDeps): BackupDeps => ({
      ...deps,
      photos: {
        ...deps.photos,
        batchCreate: async () => {
          throw new PhotosApiError(429, '');
        },
      },
    });

    it('配額用完時，已上傳的照片下次直接用留下的 token 放進相簿，不重傳', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
      await runBackup([albumA], quotaOnBatchCreate(fakes.deps));
      expect(fakes.uploadCalls).toEqual(['a1', 'a2']);

      const summary = await runBackup([albumA], fakes.deps);

      expect(summary).toMatchObject({ uploaded: 2, failed: [] });
      expect(fakes.uploadCalls).toEqual(['a1', 'a2']);
      expect(fakes.photosAlbums[0].items).toEqual(['a1', 'a2']);
      expect(fakes.pendingUploads.get('A')?.size).toBe(0);
    });

    it('放進相簿時按停止：不算失敗，token 留到下次', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1'] } });
      const controller = new AbortController();
      const deps: BackupDeps = {
        ...fakes.deps,
        photos: {
          ...fakes.deps.photos,
          batchCreate: async () => {
            controller.abort();
            throw new AbortedError();
          },
        },
      };

      const summary = await runBackup([albumA], deps, { signal: controller.signal });

      expect(summary).toMatchObject({ cancelled: true, uploaded: 0, failed: [] });
      expect(fakes.pendingUploads.get('A')?.size).toBe(1);
    });

    it('超過 23 小時的 token 已失效，丟掉並重傳照片', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1'] } });
      await runBackup([albumA], quotaOnBatchCreate(fakes.deps));
      fakes.clock.now += 24 * 60 * 60 * 1000;

      const summary = await runBackup([albumA], fakes.deps);

      expect(summary.uploaded).toBe(1);
      expect(fakes.uploadCalls).toEqual(['a1', 'a1']);
    });

    it('Google 回報某張建立失敗時，丟掉它的 token（下次重傳）', async () => {
      const fakes = createFakes({ albumAssets: { A: ['a1'] }, failCreate: ['a1'] });

      await runBackup([albumA], fakes.deps);

      expect(fakes.pendingUploads.get('A')?.size).toBe(0);
    });
  });

  it('讀取照片清單時回報已讀張數', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    const progress: BackupProgress[] = [];

    await runBackup([albumA], fakes.deps, { onProgress: (p) => progress.push(p) });

    expect(progress).toContainEqual(expect.objectContaining({ phase: 'listing', albumListed: 2 }));
  });
});
