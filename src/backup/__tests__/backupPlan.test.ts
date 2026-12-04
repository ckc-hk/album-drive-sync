import {
  chunk,
  findReusableAlbum,
  isStaleTempFile,
  mimeTypeForFile,
  pendingAssetIds,
  photosAlbumTitle,
  uploadFileName,
} from '../backupPlan';

describe('photosAlbumTitle', () => {
  it('Google 相簿名稱 = iPhone 相簿名稱（去掉前後空白）', () => {
    expect(photosAlbumTitle('  旅行 ')).toBe('旅行');
  });

  it('空白名稱改用「未命名相簿」', () => {
    expect(photosAlbumTitle('  ')).toBe('未命名相簿');
  });
});

describe('findReusableAlbum', () => {
  const appAlbums = [
    { id: 'p1', title: '旅行' },
    { id: 'p2', title: '家人' },
    { id: 'p3', title: '家人' },
  ];

  it('App 建過唯一一本同名相簿、且沒有對應到別的 iPhone 相簿時沿用', () => {
    expect(findReusableAlbum('旅行', appAlbums, new Set())).toBe('p1');
  });

  it('已對應到其他 iPhone 相簿的不沿用', () => {
    expect(findReusableAlbum('旅行', appAlbums, new Set(['p1']))).toBeNull();
  });

  it('同名的有兩本以上時無法判斷，不沿用', () => {
    expect(findReusableAlbum('家人', appAlbums, new Set())).toBeNull();
  });

  it('排除已使用的之後只剩一本時沿用', () => {
    expect(findReusableAlbum('家人', appAlbums, new Set(['p2']))).toBe('p3');
  });

  it('沒有同名相簿時回傳 null', () => {
    expect(findReusableAlbum('工作', appAlbums, new Set())).toBeNull();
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

describe('uploadFileName', () => {
  it('沿用原始檔名', () => {
    expect(uploadFileName('IMG_0001.HEIC', 'file:///tmp/IMG_0001.HEIC')).toBe('IMG_0001.HEIC');
  });

  it('編輯過的照片實際檔案是 JPEG 時，副檔名跟著實際檔案', () => {
    expect(uploadFileName('IMG_0001.HEIC', 'file:///tmp/FullSizeRender.jpg')).toBe('IMG_0001.jpg');
  });

  it('沒有原始檔名時用實際檔名', () => {
    expect(uploadFileName(null, 'file:///tmp/abc.png')).toBe('abc.png');
  });

  it('網址編碼的路徑會先解碼', () => {
    expect(uploadFileName(null, 'file:///tmp/my%20photo.jpg')).toBe('my photo.jpg');
  });

  it('檔名超過 255 字元時截短，保留副檔名', () => {
    const name = uploadFileName('a'.repeat(300) + '.HEIC', 'file:///tmp/x.HEIC');
    expect(name).toHaveLength(255);
    expect(name.endsWith('.HEIC')).toBe(true);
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

