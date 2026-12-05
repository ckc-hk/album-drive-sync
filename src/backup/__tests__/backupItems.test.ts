import { type AssetInfoLike, buildBackupItems, shouldFlushBatch } from '../backupItems';

const image = (id: string, time: number, live = false): AssetInfoLike => ({
  id,
  mediaType: 'image',
  creationTime: time,
  isLivePhoto: live,
});
const video = (id: string, time: number): AssetInfoLike => ({ id, mediaType: 'video', creationTime: time, isLivePhoto: false });

describe('buildBackupItems', () => {
  it('照片與影片依拍攝時間由舊到新排列', () => {
    const { items } = buildBackupItems([video('v1', 30), image('p1', 10), image('p2', 20)], true);

    expect(items.map((item) => item.key)).toEqual(['p1', 'p2', 'v1']);
    expect(items.map((item) => item.kind)).toEqual(['photo', 'photo', 'video']);
  });

  it('Live Photo 的短片緊接在照片後面，key 加上 #live', () => {
    const { items } = buildBackupItems([image('p1', 10, true), image('p2', 20)], true);

    expect(items).toEqual([
      { key: 'p1', assetId: 'p1', kind: 'photo' },
      { key: 'p1#live', assetId: 'p1', kind: 'livePhotoVideo' },
      { key: 'p2', assetId: 'p2', kind: 'photo' },
    ]);
  });

  it('關閉「包含影片」時略過一般影片並計數，Live Photo 短片照樣備份', () => {
    const result = buildBackupItems([image('p1', 10, true), video('v1', 20), video('v2', 30)], false);

    expect(result.items.map((item) => item.key)).toEqual(['p1', 'p1#live']);
    expect(result.skippedVideos).toBe(2);
  });

  it('音訊等其他類型略過', () => {
    const { items, skippedVideos } = buildBackupItems(
      [{ id: 'a1', mediaType: 'audio', creationTime: 5, isLivePhoto: false }, image('p1', 10)],
      true,
    );

    expect(items.map((item) => item.key)).toEqual(['p1']);
    expect(skippedVideos).toBe(0);
  });

  it('沒有拍攝時間的排在最前面，同時間依 id 排序（結果穩定）', () => {
    const { items } = buildBackupItems(
      [image('b', 10), { id: 'x', mediaType: 'image', creationTime: null, isLivePhoto: false }, image('a', 10)],
      true,
    );

    expect(items.map((item) => item.key)).toEqual(['x', 'a', 'b']);
  });
});

describe('shouldFlushBatch', () => {
  const MB = 1024 * 1024;

  it('張數到上限就送出', () => {
    expect(shouldFlushBatch({ count: 25, bytes: 10 * MB }, { maxCount: 25, maxBytes: 1024 * MB })).toBe(true);
  });

  it('總大小到上限就送出（大影片不必湊滿張數）', () => {
    expect(shouldFlushBatch({ count: 2, bytes: 1100 * MB }, { maxCount: 25, maxBytes: 1024 * MB })).toBe(true);
  });

  it('都沒到上限時繼續累積', () => {
    expect(shouldFlushBatch({ count: 3, bytes: 50 * MB }, { maxCount: 25, maxBytes: 1024 * MB })).toBe(false);
  });
});
