import {
  APP_PROPERTY_ALBUM_ID,
  APP_PROPERTY_ASSET_ID,
  assignFolderNames,
  buildAppProperties,
  chunk,
  creationTimeToIso,
  driveFileName,
  isStaleTempFile,
  mimeTypeForFile,
  pendingAssetIds,
  uploadedAssetsFromDrive,
} from '../backupPlan';

describe('assignFolderNames', () => {
  it('資料夾名稱 = 相簿名稱（去掉前後空白）', () => {
    const names = assignFolderNames([{ id: 'a', title: ' 旅行 ' }]);

    expect(names.get('a')).toBe('旅行');
  });

  it('同名相簿依 id 排序後，第二個起加上編號', () => {
    const names = assignFolderNames([
      { id: 'b', title: '旅行' },
      { id: 'a', title: '旅行' },
      { id: 'c', title: '旅行' },
    ]);

    expect(names.get('a')).toBe('旅行');
    expect(names.get('b')).toBe('旅行 (2)');
    expect(names.get('c')).toBe('旅行 (3)');
  });

  it('編號後的名稱和其他相簿撞名時繼續往後編', () => {
    const names = assignFolderNames([
      { id: 'a', title: '旅行' },
      { id: 'b', title: '旅行' },
      { id: 'c', title: '旅行 (2)' },
    ]);

    expect(new Set(names.values()).size).toBe(3);
    expect(names.get('c')).toBe('旅行 (2)');
    expect(names.get('b')).toBe('旅行 (3)');
  });

  it('避開 Drive 上其他相簿已經使用的資料夾名稱', () => {
    const names = assignFolderNames([{ id: 'new', title: '旅行' }], new Set(['旅行']));

    expect(names.get('new')).toBe('旅行 (2)');
  });

  it('空白名稱改用「未命名相簿」', () => {
    expect(assignFolderNames([{ id: 'a', title: '  ' }]).get('a')).toBe('未命名相簿');
  });
});

describe('creationTimeToIso', () => {
  it('expo-media-library 給的是「秒」，轉成 ISO 8601', () => {
    expect(creationTimeToIso(1717200000)).toBe('2024-06-01T00:00:00.000Z');
  });

  it('沒有時間或不合理時回傳 undefined', () => {
    expect(creationTimeToIso(null)).toBeUndefined();
    expect(creationTimeToIso(0)).toBeUndefined();
    expect(creationTimeToIso(Number.NaN)).toBeUndefined();
  });
});

describe('isStaleTempFile', () => {
  const hour = 60 * 60 * 1000;

  it('超過保留時間的暫存檔可以刪', () => {
    expect(isStaleTempFile(0, 25 * hour, 24 * hour)).toBe(true);
  });

  it('較新的暫存檔可能還在背景上傳，保留', () => {
    expect(isStaleTempFile(20 * hour, 25 * hour, 24 * hour)).toBe(false);
  });

  it('讀不到修改時間時保留', () => {
    expect(isStaleTempFile(null, 25 * hour, 24 * hour)).toBe(false);
  });
});

describe('uploadedAssetsFromDrive', () => {
  it('從 Drive 檔案的自訂屬性整理出「照片 id → Drive 檔案 id」', () => {
    const uploaded = uploadedAssetsFromDrive([
      { id: 'f1', name: 'a.jpg', appProperties: { [APP_PROPERTY_ASSET_ID]: 'ph://1' } },
      { id: 'f2', name: 'b.jpg', appProperties: { [APP_PROPERTY_ASSET_ID]: 'ph://2' } },
    ]);

    expect([...uploaded]).toEqual([
      ['ph://1', 'f1'],
      ['ph://2', 'f2'],
    ]);
  });

  it('略過沒有照片 id 的檔案（例如使用者自己放進資料夾的）', () => {
    const uploaded = uploadedAssetsFromDrive([{ id: 'f1', name: 'note.txt', appProperties: {} }]);

    expect(uploaded.size).toBe(0);
  });
});

describe('pendingAssetIds', () => {
  it('排除已備份的，保留原順序', () => {
    expect(pendingAssetIds(['1', '2', '3', '4'], new Set(['2', '4']))).toEqual(['1', '3']);
  });
});

describe('chunk', () => {
  it('切成固定大小的批次，最後一批可較小', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('空陣列回傳空陣列', () => {
    expect(chunk([], 3)).toEqual([]);
  });

  it('批次大小必須為正整數', () => {
    expect(() => chunk([1], 0)).toThrow();
  });
});

describe('driveFileName', () => {
  it('沿用原始檔名', () => {
    expect(driveFileName('IMG_0001.HEIC', 'file:///tmp/IMG_0001.HEIC')).toBe('IMG_0001.HEIC');
  });

  it('編輯過的照片實際檔案是 JPEG 時，副檔名跟著實際檔案', () => {
    expect(driveFileName('IMG_0001.HEIC', 'file:///tmp/FullSizeRender.jpg')).toBe('IMG_0001.jpg');
  });

  it('沒有原始檔名時用實際檔名', () => {
    expect(driveFileName(null, 'file:///tmp/abc.png')).toBe('abc.png');
  });

  it('網址編碼的路徑會先解碼', () => {
    expect(driveFileName(null, 'file:///tmp/my%20photo.jpg')).toBe('my photo.jpg');
  });
});

describe('mimeTypeForFile', () => {
  it.each([
    ['a.HEIC', 'image/heic'],
    ['a.heif', 'image/heif'],
    ['a.jpg', 'image/jpeg'],
    ['a.JPEG', 'image/jpeg'],
    ['a.png', 'image/png'],
    ['a.gif', 'image/gif'],
    ['a.dng', 'image/x-adobe-dng'],
    ['a.mov', 'video/quicktime'],
    ['a.mp4', 'video/mp4'],
    ['a.xyz', 'application/octet-stream'],
    ['noext', 'application/octet-stream'],
  ])('%s → %s', (name, mime) => {
    expect(mimeTypeForFile(name)).toBe(mime);
  });
});

describe('buildAppProperties', () => {
  it('標記相簿與照片 id，之後可用來查哪些已上傳', () => {
    expect(buildAppProperties('album-1', 'ph://ABC/L0/001')).toEqual({
      [APP_PROPERTY_ALBUM_ID]: 'album-1',
      [APP_PROPERTY_ASSET_ID]: 'ph://ABC/L0/001',
    });
  });

  it('超過 Drive 限制（key + value 124 bytes）時拋錯', () => {
    expect(() => buildAppProperties('a', 'x'.repeat(200))).toThrow();
  });
});
