import { APP_PROPERTY_ALBUM_ID, APP_PROPERTY_ASSET_ID } from '../backupPlan';
import { type BackupDeps, type BackupProgress, type PreparedAsset, runBackup } from '../backupRunner';

type FakeFile = { id: string; name: string; parentId: string; appProperties: Record<string, string> };

/** 記憶體裡的假 Drive + 假相簿 + 假上傳，用來驗證備份流程。 */
function createFakes(options: {
  albumAssets: Record<string, string[]>;
  failPrepare?: string[];
  failUpload?: string[];
  existingFiles?: FakeFile[];
}) {
  const files: FakeFile[] = [...(options.existingFiles ?? [])];
  let nextId = files.length + 1;
  const sessions = new Map<string, Omit<FakeFile, 'id'>>();
  const cleaned: string[] = [];
  const uploadCalls: string[] = [];
  const marked: string[] = [];

  const newId = () => `id${nextId++}`;

  const deps: BackupDeps = {
    rootFolderName: '相簿備份',
    batchSize: 2,
    drive: {
      async ensureFolder(name, parentId) {
        const found = files.find((f) => f.name === name && f.parentId === (parentId ?? 'root'));
        if (found) return { id: found.id, name: found.name };
        const created = { id: newId(), name, parentId: parentId ?? 'root', appProperties: {} };
        files.push(created);
        return { id: created.id, name };
      },
      async listChildFolders(parentId) {
        return files.filter((f) => f.parentId === parentId && f.name !== '' && !f.appProperties[APP_PROPERTY_ASSET_ID]);
      },
      async findFolderByAppProperty(key, value, parentId) {
        const found = files.find((f) => f.parentId === parentId && f.appProperties[key] === value);
        return found ? { id: found.id, name: found.name } : null;
      },
      async createFolder(name, parentId, appProperties) {
        const created = { id: newId(), name, parentId: parentId ?? 'root', appProperties: { ...(appProperties ?? {}) } };
        files.push(created);
        return { id: created.id, name };
      },
      async listFilesWithAppProperty(folderId, key, value) {
        return files.filter((f) => f.parentId === folderId && f.appProperties[key] === value);
      },
      async createResumableSession(metadata) {
        const uri = `session:${sessions.size + 1}`;
        sessions.set(uri, { name: metadata.name, parentId: metadata.parentId, appProperties: { ...metadata.appProperties } });
        return uri;
      },
    },
    media: {
      async listImageAssetIds(albumId) {
        return options.albumAssets[albumId] ?? [];
      },
      async prepare(assetId): Promise<PreparedAsset> {
        if (options.failPrepare?.includes(assetId)) throw new Error(`無法讀取 ${assetId}`);
        return {
          assetId,
          localUri: `file:///cache/${assetId}.jpg`,
          name: `${assetId}.jpg`,
          mimeType: 'image/jpeg',
          size: 100,
          cleanup: () => cleaned.push(assetId),
        };
      },
    },
    uploader: {
      async upload(sessionUri, prepared) {
        uploadCalls.push(prepared.assetId);
        if (options.failUpload?.includes(prepared.assetId)) throw new Error('網路錯誤');
        const session = sessions.get(sessionUri)!;
        const file = { id: newId(), ...session };
        files.push(file);
        return { fileId: file.id };
      },
    },
    records: {
      async replaceAlbum() {},
      async markUploaded(albumId, assetId) {
        marked.push(`${albumId}:${assetId}`);
      },
    },
  };

  return { deps, files, cleaned, uploadCalls, marked };
}

const albumA = { id: 'A', title: '旅行' };
const albumB = { id: 'B', title: '家人' };

describe('runBackup', () => {
  it('在根資料夾底下為每個相簿建立同名資料夾並上傳全部照片', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'], B: ['b1'] } });

    const summary = await runBackup([albumA, albumB], fakes.deps);

    expect(summary).toMatchObject({ uploaded: 4, alreadyBackedUp: 0, failed: [], cancelled: false });
    const root = fakes.files.find((f) => f.name === '相簿備份')!;
    const folderA = fakes.files.find((f) => f.name === '旅行')!;
    expect(folderA.parentId).toBe(root.id);
    expect(folderA.appProperties[APP_PROPERTY_ALBUM_ID]).toBe('A');
    const photosInA = fakes.files.filter((f) => f.parentId === folderA.id);
    expect(photosInA.map((f) => f.appProperties[APP_PROPERTY_ASSET_ID])).toEqual(['a1', 'a2', 'a3']);
  });

  it('再跑一次時不重複上傳', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2'] } });
    await runBackup([albumA], fakes.deps);
    fakes.uploadCalls.length = 0;

    const summary = await runBackup([albumA], fakes.deps);

    expect(summary).toMatchObject({ uploaded: 0, alreadyBackedUp: 2 });
    expect(fakes.uploadCalls).toEqual([]);
    expect(fakes.files.filter((f) => f.name === '旅行')).toHaveLength(1);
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

  it('相簿改名後仍沿用原本的資料夾（用相簿 id 找）', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    await runBackup([albumA], fakes.deps);

    await runBackup([{ id: 'A', title: '旅行 2024' }], fakes.deps);

    const folders = fakes.files.filter((f) => f.appProperties[APP_PROPERTY_ALBUM_ID] === 'A' && !f.appProperties[APP_PROPERTY_ASSET_ID]);
    expect(folders).toHaveLength(1);
  });

  it('同名相簿放進不同資料夾', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'], C: ['c1'] } });

    await runBackup([albumA, { id: 'C', title: '旅行' }], fakes.deps);

    const names = fakes.files.filter((f) => f.appProperties[APP_PROPERTY_ALBUM_ID] && !f.appProperties[APP_PROPERTY_ASSET_ID]).map((f) => f.name);
    expect(names.sort()).toEqual(['旅行', '旅行 (2)']);
  });

  it('單張失敗不影響其他照片，並回報失敗原因', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3'] }, failPrepare: ['a1'], failUpload: ['a3'] });

    const summary = await runBackup([albumA], fakes.deps);

    expect(summary.uploaded).toBe(1);
    expect(summary.failed.map((f) => [f.assetId, f.albumTitle, f.message])).toEqual([
      ['a1', '旅行', '無法讀取 a1'],
      ['a3', '旅行', '網路錯誤'],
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

    expect(fakes.marked).toEqual(['A:a1']);
  });

  it('準備階段按停止：已準備好的照完傳完，其餘不算失敗', async () => {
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

  it('不把取消訊號傳給上傳（交出的這一批讓它傳完）', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1'] } });
    const signals: (AbortSignal | undefined)[] = [];
    const upload = fakes.deps.uploader.upload;
    const deps: BackupDeps = {
      ...fakes.deps,
      uploader: {
        upload: async (uri, prepared, signal) => {
          signals.push(signal);
          return upload(uri, prepared);
        },
      },
    };

    await runBackup([albumA], deps, { signal: new AbortController().signal });

    expect(signals).toEqual([undefined]);
  });

  it('取消後不再開始下一批，已完成的保留', async () => {
    const fakes = createFakes({ albumAssets: { A: ['a1', 'a2', 'a3', 'a4', 'a5'] } });
    const controller = new AbortController();
    const progress: BackupProgress[] = [];

    const summary = await runBackup([albumA], fakes.deps, {
      signal: controller.signal,
      onProgress: (p) => {
        progress.push(p);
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

    const last = progress[progress.length - 1];
    expect(last).toMatchObject({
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
