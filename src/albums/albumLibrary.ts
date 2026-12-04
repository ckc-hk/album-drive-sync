import { Album, AlbumType } from 'expo-media-library';

import type { AlbumSummary } from './albumSelection';

/**
 * 讀出 iPhone 上的相簿與各自的照片數。
 * 只讀 metadata，不碰照片內容；相簿數量通常在數百個以內，逐一查數量即可。
 */
export async function loadAlbumSummaries(): Promise<readonly AlbumSummary[]> {
  const metadata = await Album.getAlbumsMetadata();
  console.log(`[albums] found ${metadata.length} albums`);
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
