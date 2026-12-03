// 相簿清單整理與勾選邏輯（純函式，不碰原生 API，方便單元測試）。

import { type DatedTitle, compareDatedTitles, parseDatedTitle } from './datedAlbum';

export type AlbumKind = 'user' | 'smart';

export type AlbumSummary = {
  readonly id: string;
  readonly title: string;
  readonly kind: AlbumKind;
  /** 目前可存取的照片／影片數；「只允許選取的照片」時只算得到被選的那些。 */
  readonly assetCount: number;
};

export type AlbumSections = {
  readonly user: readonly AlbumSummary[];
  readonly smart: readonly AlbumSummary[];
  /** 以年月命名的使用者相簿（例如 2024-05），新的在前 */
  readonly dated: readonly AlbumSummary[];
};

const TITLE_LOCALE = 'zh-Hant';

function byTitle(a: AlbumSummary, b: AlbumSummary): number {
  return a.title.localeCompare(b.title, TITLE_LOCALE) || a.id.localeCompare(b.id);
}

/** 分成使用者相簿／系統相簿／年月相簿並排序；隱藏空相簿，但已勾選的保留。 */
export function buildAlbumSections(
  albums: readonly AlbumSummary[],
  selectedIds: ReadonlySet<string>,
): AlbumSections {
  const visible = albums.filter((album) => album.assetCount > 0 || selectedIds.has(album.id));
  const sorted = [...visible].sort(byTitle);
  const user = sorted.filter((album) => album.kind === 'user');

  const dated = user
    .map((album) => ({ album, date: parseDatedTitle(album.title) }))
    .filter((entry): entry is { album: AlbumSummary; date: DatedTitle } => entry.date !== null)
    .sort((a, b) => compareDatedTitles(a.date, b.date))
    .map((entry) => entry.album);
  const datedIds = new Set(dated.map((album) => album.id));

  return {
    user: user.filter((album) => !datedIds.has(album.id)),
    smart: sorted.filter((album) => album.kind === 'smart'),
    dated,
  };
}

export function toggleSelection(selectedIds: ReadonlySet<string>, albumId: string): ReadonlySet<string> {
  const next = new Set(selectedIds);
  if (next.has(albumId)) {
    next.delete(albumId);
  } else {
    next.add(albumId);
  }
  return next;
}

export type ReconciledSelection = {
  /** 已勾選且目前仍找得到的相簿，順序同 albums。 */
  readonly present: readonly AlbumSummary[];
  /** 已勾選但目前找不到的相簿 id（被刪除，或權限縮小）。不自動移除，由 UI 提示。 */
  readonly missingIds: readonly string[];
};

export function reconcileSelection(
  selectedIds: ReadonlySet<string>,
  albums: readonly AlbumSummary[],
): ReconciledSelection {
  const availableIds = new Set(albums.map((album) => album.id));
  return {
    present: albums.filter((album) => selectedIds.has(album.id)),
    missingIds: [...selectedIds].filter((id) => !availableIds.has(id)),
  };
}

/** 名稱重複的相簿（去掉前後空白後比較）；它們在 Drive 上會對到同一個資料夾名稱。 */
export function findDuplicateTitles(albums: readonly AlbumSummary[]): ReadonlySet<string> {
  const counts = new Map<string, number>();
  for (const album of albums) {
    const title = album.title.trim();
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([title]) => title));
}
