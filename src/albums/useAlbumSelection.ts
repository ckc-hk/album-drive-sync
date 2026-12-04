import { addListener, presentPermissionsPicker, usePermissions } from 'expo-media-library';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking } from 'react-native';

import { getDatabase } from '../db/database';
import { clearAlbumCoverCache } from './albumCover';
import { loadAlbumSummaries } from './albumLibrary';
import {
  type AlbumSummary,
  buildAlbumSections,
  findDuplicateTitles,
  reconcileSelection,
  toggleSelection,
} from './albumSelection';
import { describePhotoAccess } from './photoAccess';
import { type SelectedAlbum, createSqliteSelectionStore } from './selectionStore';

async function getSelectionStore() {
  return createSqliteSelectionStore(await getDatabase());
}

/** 相簿變動通知停止多久後才重新整理 */
const LIBRARY_CHANGE_DEBOUNCE_MS = 3000;

/** 相簿清單畫面的狀態：權限、相簿、勾選（勾選會立即存進 SQLite）。 */
export function useAlbumSelection() {
  const [permission, requestPermission, refreshPermission] = usePermissions();
  const access = describePhotoAccess(permission);
  const canRead = access === 'full' || access === 'limited';

  // null = 還沒讀過相簿清單
  const [loadedAlbums, setLoadedAlbums] = useState<readonly AlbumSummary[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [stored, setStored] = useState<readonly SelectedAlbum[]>([]);
  // 開 App 時讀到的勾選：這些相簿固定排在最前面，這次使用期間不再變動
  const [pinnedIds, setPinnedIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const storedRef = useRef(stored);
  useEffect(() => {
    storedRef.current = stored;
  }, [stored]);

  const albums = useMemo(() => loadedAlbums ?? [], [loadedAlbums]);
  const loading = refreshing || (canRead && loadedAlbums === null);

  const selectedIds = useMemo(() => new Set(stored.map((album) => album.id)), [stored]);

  // 讀取已儲存的勾選（和權限無關，App 一打開就讀）
  useEffect(() => {
    getSelectionStore()
      .then((store) => store.load())
      .then((loaded) => {
        setStored(loaded);
        setPinnedIds(new Set(loaded.map((album) => album.id)));
      })
      .catch((err: unknown) => {
        console.error('[albums] load selection failed', err);
        setError('讀取已勾選的相簿失敗');
      });
  }, []);

  // 相簿內容變動後遞增，讓各列重新查封面
  const [coverVersion, setCoverVersion] = useState(0);

  const fetchAlbums = useCallback(async () => {
    try {
      const result = await loadAlbumSummaries();
      clearAlbumCoverCache();
      setCoverVersion((v) => v + 1);
      setLoadedAlbums(result);
      setError(null);
    } catch (err) {
      console.error('[albums] load albums failed', err);
      setLoadedAlbums((prev) => prev ?? []);
      setError('讀取相簿失敗，下拉可重試');
    }
  }, []);

  /** 下拉重新整理 */
  const reloadAlbums = useCallback(async () => {
    setRefreshing(true);
    await fetchAlbums();
    setRefreshing(false);
  }, [fetchAlbums]);

  // 取得讀取權限後第一次載入
  useEffect(() => {
    if (!canRead) return;
    let cancelled = false;
    loadAlbumSummaries().then(
      (result) => {
        if (cancelled) return;
        setLoadedAlbums(result);
        setError(null);
      },
      (err: unknown) => {
        if (cancelled) return;
        console.error('[albums] load albums failed', err);
        setLoadedAlbums([]);
        setError('讀取相簿失敗，下拉可重試');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [canRead]);

  // 相簿內容或「選取的照片」改變時重新整理。
  // iOS 會連續發出大量通知（備份讀檔觸發 iCloud 下載原圖、iCloud 同步），
  // 等通知停下來一段時間才重新整理一次，避免每張照片都重算所有相簿。
  useEffect(() => {
    if (!canRead) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const subscription = addListener(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        refreshPermission();
        fetchAlbums();
      }, LIBRARY_CHANGE_DEBOUNCE_MS);
    });
    return () => {
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [canRead, refreshPermission, fetchAlbums]);

  const toggle = useCallback(
    async (album: AlbumSummary) => {
      const previous = storedRef.current;
      const nextIds = toggleSelection(new Set(previous.map((a) => a.id)), album.id);
      const knownTitles = new Map(previous.map((a) => [a.id, a.title]));
      knownTitles.set(album.id, album.title);
      const next = [...nextIds].map((id) => ({ id, title: knownTitles.get(id) ?? id }));

      setStored(next); // 先更新畫面，存檔失敗再還原
      try {
        await (await getSelectionStore()).save(next);
        console.log(`[albums] saved selection: ${next.map((a) => a.title).join('、') || '（無）'}`);
      } catch (err) {
        console.error('[albums] save selection failed', err);
        setStored(previous);
        setError('儲存勾選失敗，請再試一次');
      }
    },
    [],
  );

  const forgetMissing = useCallback(async (missingIds: readonly string[]) => {
    const previous = storedRef.current;
    const next = previous.filter((album) => !missingIds.includes(album.id));
    setStored(next);
    try {
      await (await getSelectionStore()).save(next);
    } catch (err) {
      console.error('[albums] save selection failed', err);
      setStored(previous);
      setError('儲存勾選失敗，請再試一次');
    }
  }, []);

  const sections = useMemo(
    () => buildAlbumSections(albums, selectedIds, pinnedIds),
    [albums, selectedIds, pinnedIds],
  );
  const reconciled = useMemo(() => reconcileSelection(selectedIds, albums), [selectedIds, albums]);
  const duplicateTitles = useMemo(() => findDuplicateTitles(reconciled.present), [reconciled]);
  const missingAlbums = useMemo(
    () => stored.filter((album) => reconciled.missingIds.includes(album.id)),
    [stored, reconciled],
  );

  return {
    access,
    loading,
    error,
    sections,
    selectedIds,
    coverVersion,
    selectedAlbums: reconciled.present,
    missingAlbums: canRead && !loading && albums.length > 0 ? missingAlbums : [],
    duplicateTitles,
    toggle,
    forgetMissing,
    requestPermission,
    openSettings: () => Linking.openSettings(),
    pickMorePhotos: () => presentPermissionsPicker(),
    reloadAlbums,
  };
}
