import { Album, AlbumType } from 'expo-media-library';

import type { AlbumSummary } from './albumSelection';
import { parseDatedTitle } from './datedAlbum';

/**
 * 讀出 iPhone 上的相簿與各自的照片數。
 * 只讀 metadata，不碰照片內容；相簿數量通常在數百個以內，逐一查數量即可。
 */
export async function loadAlbumSummaries(): Promise<readonly AlbumSummary[]> {
  const metadata = await Album.getAlbumsMetadata();
  console.log(`[albums] found ${metadata.length} albums`);
  // 診斷：看起來像年月、卻沒被歸進「按年月的相簿」的名稱（JSON 會顯示隱藏字元）
  const suspicious = metadata
    .map(({ title }) => title)
    .filter((title) => /d|年|月/.test(title) && parseDatedTitle(title) === null);
  if (suspicious.length > 0) console.log(`[albums] not dated: ${JSON.stringify(suspicious.slice(0, 20))}`);
  return Promise.all(
    metadata.map(async ({ id, title, type }) => {
      let assetCount = 0;
      try {
        assetCount = await new Album(id).getAssetCount();
      } catch (error) {
        console.warn('[albums] getAssetCount failed', id, error);
      }
      return {
        id,
        title,
        kind: type === AlbumType.SMART_ALBUM ? 'smart' : 'user',
        assetCount,
      } satisfies AlbumSummary;
    }),
  );
}
