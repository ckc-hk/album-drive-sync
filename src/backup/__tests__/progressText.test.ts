import type { BackupProgress } from '../backupRunner';
import { albumLine, elapsedText, stepText } from '../progressText';

const MB = 1024 * 1024;
const base: BackupProgress = {
  phase: 'preparing',
  albumTitle: 'Star',
  albumIndex: 0,
  albumCount: 3,
  albumListed: 0,
  albumPending: 76,
  albumDone: 34,
  batchBytesSent: 0,
  batchBytesTotal: 0,
  batchItems: 0,
  currentKind: null,
  stepStartedAt: 0,
  uploaded: 0,
  failed: 0,
  alreadyBackedUp: 0,
};
const at = (patch: Partial<BackupProgress>): BackupProgress => ({ ...base, ...patch });

describe('albumLine', () => {
  it('相簿名稱、第幾個相簿、完成數', () => {
    expect(albumLine(base)).toBe('Star（第 1/3 個相簿）・34/76');
  });

  it('還沒算出要傳幾個時不顯示完成數', () => {
    expect(albumLine(at({ phase: 'listing', albumPending: 0, albumDone: 0 }))).toBe('Star（第 1/3 個相簿）');
  });
});

describe('stepText', () => {
  it('確認 Google 相簿', () => {
    expect(stepText(at({ phase: 'album' }))).toBe('確認 Google 相簿…');
  });

  it('讀清單時顯示已讀到幾個', () => {
    expect(stepText(at({ phase: 'listing' }))).toBe('讀取相簿清單…（照片多的相簿要等一下）');
    expect(stepText(at({ phase: 'listing', albumListed: 1200 }))).toBe('讀取相簿清單…已讀到 1,200 個');
  });

  it('準備中顯示第幾個與種類', () => {
    expect(stepText(at({ batchItems: 3, currentKind: 'photo' }))).toBe('準備這一批的第 3 個：照片，複製到暫存…');
    expect(stepText(at({ batchItems: 4, currentKind: 'video' }))).toBe(
      '準備這一批的第 4 個：影片，匯出到暫存…（大影片或在 iCloud 上的要久一點）',
    );
    expect(stepText(at({ batchItems: 5, currentKind: 'livePhotoVideo' }))).toBe(
      '準備這一批的第 5 個：Live Photo 短片，複製到暫存…',
    );
  });

  it('準備中但還沒開始某個項目', () => {
    expect(stepText(at({ batchItems: 0 }))).toBe('整理要備份的項目…');
  });

  it('上傳時顯示 MB；還沒開始傳時說明在等 iOS', () => {
    expect(stepText(at({ phase: 'uploading', batchItems: 25, batchBytesTotal: 123 * MB }))).toBe(
      '上傳這一批 25 個：等 iOS 開始傳…',
    );
    expect(
      stepText(at({ phase: 'uploading', batchItems: 25, batchBytesSent: 12 * MB, batchBytesTotal: 123 * MB })),
    ).toBe('上傳這一批 25 個：12/123 MB');
  });

  it('放進 Google 相簿', () => {
    expect(stepText(at({ phase: 'adding', batchItems: 25 }))).toBe('放進 Google 相簿（25 個）…');
  });

  it('相簿完成', () => {
    expect(stepText(at({ phase: 'done' }))).toBe('這個相簿完成');
  });
});

describe('stepText（正在停止）', () => {
  it('上傳中：取消還沒傳完的', () => {
    expect(stepText(at({ phase: 'uploading', batchItems: 25 }), true)).toBe('取消還沒傳完的檔案…');
  });

  it('放進相簿中：等已傳完的放好再停', () => {
    expect(stepText(at({ phase: 'adding', batchItems: 12 }), true)).toBe(
      '把已傳完的 12 個放進 Google 相簿，放好就停止…',
    );
  });

  it('其他步驟：做完目前這一步就停', () => {
    expect(stepText(at({ phase: 'preparing', batchItems: 3, currentKind: 'video' }), true)).toBe(
      '等目前這一步結束，清掉暫存檔…',
    );
    expect(stepText(at({ phase: 'listing' }), true)).toBe('等目前這一步結束，清掉暫存檔…');
  });
});

describe('elapsedText', () => {
  it('不到 10 秒不顯示', () => {
    expect(elapsedText(at({ stepStartedAt: 0 }), 9_000)).toBeNull();
  });

  it('秒與分', () => {
    expect(elapsedText(at({ stepStartedAt: 0 }), 45_000)).toBe('這一步已 45 秒');
    expect(elapsedText(at({ stepStartedAt: 0 }), 125_000)).toBe('這一步已 2 分 5 秒');
  });

  it('上傳中顯示多久沒有進度', () => {
    expect(elapsedText(at({ phase: 'uploading', stepStartedAt: 0 }), 45_000)).toBe('已 45 秒沒有進度');
  });
});
