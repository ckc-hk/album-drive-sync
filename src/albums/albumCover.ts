import { Album, AssetField, Query } from 'expo-media-library';
import { useEffect, useState } from 'react';

import { toPhotoLibraryUri } from './assetUri';

// 相簿封面＝相簿裡最新的一張。結果快取在記憶體，捲動時不重複查詢。
const coverCache = new Map<string, Promise<string | null>>();

async function queryLatestAssetUri(albumId: string): Promise<string | null> {
  const [latest] = await new Query()
    .album(new Album(albumId))
    .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
    .limit(1)
    .exeForMetadata();
  return latest ? toPhotoLibraryUri(latest.id) : null;
}

export function loadAlbumCoverUri(albumId: string): Promise<string | null> {
  let cached = coverCache.get(albumId);
  if (!cached) {
    cached = queryLatestAssetUri(albumId).catch((error: unknown) => {
      console.warn('[albums] load cover failed', albumId, error);
      coverCache.delete(albumId); // 下次再試
      return null;
    });
    coverCache.set(albumId, cached);
  }
  return cached;
}

/** 相簿內容改變時清掉快取，讓封面重新查詢。 */
export function clearAlbumCoverCache(): void {
  coverCache.clear();
}

export function useAlbumCover(albumId: string, refreshKey: number): string | null {
  const [cover, setCover] = useState<{ albumId: string; uri: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAlbumCoverUri(albumId).then((uri) => {
      if (!cancelled) setCover({ albumId, uri });
    });
    return () => {
      cancelled = true;
    };
  }, [albumId, refreshKey]);

  return cover?.albumId === albumId ? cover.uri : null;
}
