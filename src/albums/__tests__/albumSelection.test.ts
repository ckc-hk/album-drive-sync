import {
  type AlbumSummary,
  buildAlbumSections,
  findDuplicateTitles,
  reconcileSelection,
  toggleSelection,
} from '../albumSelection';

const album = (id: string, title: string, assetCount: number, kind: AlbumSummary['kind'] = 'user'): AlbumSummary => ({
  id,
  title,
  assetCount,
  kind,
});

describe('buildAlbumSections', () => {
  it('把使用者相簿與智慧相簿分開，各自依名稱排序', () => {
    const albums = [
      album('3', 'Travel', 5),
      album('s1', 'Favorites', 3, 'smart'),
      album('1', 'Family', 2),
      album('s2', 'Screenshots', 9, 'smart'),
    ];

    const sections = buildAlbumSections(albums, new Set());

    expect(sections.user.map((a) => a.id)).toEqual(['1', '3']);
    expect(sections.smart.map((a) => a.id)).toEqual(['s1', 's2']);
  });

  it('隱藏沒有照片的相簿', () => {
    const sections = buildAlbumSections([album('1', 'A', 0), album('2', 'B', 1)], new Set());

    expect(sections.user.map((a) => a.id)).toEqual(['2']);
  });

  it('已勾選的空相簿仍然顯示，讓使用者能取消勾選', () => {
    const sections = buildAlbumSections([album('1', 'A', 0)], new Set(['1']));

    expect(sections.user.map((a) => a.id)).toEqual(['1']);
  });

  it('不修改傳入的陣列', () => {
    const albums = [album('2', 'B', 1), album('1', 'A', 1)];
    const snapshot = albums.map((a) => a.id);

    buildAlbumSections(albums, new Set());

    expect(albums.map((a) => a.id)).toEqual(snapshot);
  });
});

describe('toggleSelection', () => {
  it('未勾選的加入，已勾選的移除', () => {
    const once = toggleSelection(new Set(['a']), 'b');
    const twice = toggleSelection(once, 'a');

    expect([...once].sort()).toEqual(['a', 'b']);
    expect([...twice]).toEqual(['b']);
  });

  it('回傳新的 Set，不修改原本的', () => {
    const original = new Set(['a']);

    const next = toggleSelection(original, 'b');

    expect(next).not.toBe(original);
    expect([...original]).toEqual(['a']);
  });
});

describe('reconcileSelection', () => {
  it('分出仍存在與已找不到的已勾選相簿', () => {
    const result = reconcileSelection(new Set(['a', 'gone', 'b']), [album('a', 'A', 1), album('b', 'B', 1)]);

    expect(result.present.map((a) => a.id)).toEqual(['a', 'b']);
    expect(result.missingIds).toEqual(['gone']);
  });

  it('沒有勾選任何相簿時兩者皆為空', () => {
    const result = reconcileSelection(new Set(), [album('a', 'A', 1)]);

    expect(result.present).toEqual([]);
    expect(result.missingIds).toEqual([]);
  });
});

describe('findDuplicateTitles', () => {
  it('找出名稱重複的相簿名稱（Drive 資料夾會撞名）', () => {
    const duplicates = findDuplicateTitles([album('1', '旅行', 1), album('2', '旅行', 2), album('3', '家人', 1)]);

    expect([...duplicates]).toEqual(['旅行']);
  });

  it('前後空白不同也視為同名', () => {
    const duplicates = findDuplicateTitles([album('1', '旅行', 1), album('2', ' 旅行 ', 1)]);

    expect([...duplicates]).toEqual(['旅行']);
  });
});
