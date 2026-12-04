import { PhotosApiError } from '../../photos/photosClient';
import { type BackupDeps, type BackupProgress, type PreparedAsset, runBackup } from '../backupRunner';

type FakeAlbum = { id: string; title: string; items: string[] };

/** 記憶體裡的假 Google 相簿 + 假 iPhone 相簿 + 假上傳 + 假本機紀錄。 */
function createFakes(options: {
  albumAssets: Record<string, string[]>;
  /** 相簿裡照片以外（影片）的數量 */
  albumVideos?: Record<string, number>;
  failPrepare?: string[];
  failUpload?: string[];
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

  const deps: BackupDeps = {
    batchSize: 2,
    getAccessToken: async () => 'token',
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
      async listImageAssetIds(albumId) {
        return options.albumAssets[albumId] ?? [];
      },
      async countAssets(albumId) {
        return (options.albumAssets[albumId]?.length ?? 0) + (options.albumVideos?.[albumId] ?? 0);
      },
      async prepare(assetId): Promise<PreparedAsset> {
        if (options.failPrepare?.includes(assetId)) throw new Error(`無法讀取 ${assetId}`);
        return {
          assetId,
          localUri: `file:///cache/${assetId}.jpg`,
          name: `${assetId}.jpg`,
          mimeType: 'image/jpeg',
          cleanup: () => cleaned.push(assetId),
        };
      },
    },
    uploader: {
      async upload(prepared) {
        uploadCalls.push(prepared.assetId);
        if (options.failUpload?.includes(prepared.assetId)) throw new Error('網路錯誤');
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
    },
  };

  return { deps, photosAlbums, cleaned, uploadCalls, batchCreateSizes, links, uploaded };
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

  it('回報相簿裡沒有備份的影片數（第一版只備份照片）', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'], B: ['b1'] }, albumVideos: { A: 2, B: 1 } });

    const summary = await runBackup([albumA, albumB], fakes.deps);

    expect(summary).toMatchObject({ uploaded: 2, skippedVideos: 3 });
  });

  it('讀不到相簿總數時不影響備份，影片數當 0', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    const deps: BackupDeps = {
      ...fakes.deps,
      media: {
        ...fakes.deps.media,
        countAssets: async () => {
          throw new Error('x');
        },
      },
    };

    const summary = await runBackup([albumA], deps);

    expect(summary).toMatchObject({ uploaded: 1, skippedVideos: 0, failed: [] });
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
      media: { ...fakes.deps.media, listImageAssetIds: async () => ['a1', 'a2'] },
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
    expect(summary.uploaded).toBe(1); // a1 同批已上傳完成，照樣放進相簿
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

  it('準備階段按停止：已準備好的照樣傳完，其餘不算失敗', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3', 'a4'] } });
    const controller = new AbortController();
    const prepare = fakes.deps.media.prepare;
    const deps: BackupDeps = {
      ...fakes.deps,
      batchSize: 4,
      media: {
        ...fakes.deps.media,
        prepare: async (assetId) => {
          const prepared = await prepare(assetId);
          if (assetId === 'a2') controller.abort();
          return prepared;
        },
      },
    };

    const summary = await runBackup([albumA], deps, { signal: controller.signal });

    expect(summary).toMatchObject({ cancelled: true, uploaded: 2, failed: [] });
    expect(fakes.uploadCalls).toEqual(['a1', 'a2']);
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
        listImageAssetIds: async (albumId) => {
          if (albumId === 'A') throw new Error('相簿不存在');
          return fakes.deps.media.listImageAssetIds(albumId);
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
});
