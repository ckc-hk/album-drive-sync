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
  it('開 App 時已勾選的相簿（pinnedIds）放在最前面的「已勾選」組，並從原本的組移除', () => {
    const albums = [
      album('1', 'Family', 2),
      album('2', 'Travel', 5),
      album('d1', '2024-05', 3),
      album('d2', '2023-01', 3),
      album('s1', 'Favorites', 3, 'smart'),
    ];

    const sections = buildAlbumSections(albums, new Set(['2']), new Set(['2', 'd2', 's1', 'd1']));

    expect(sections.pinned.map((a) => a.id)).toEqual(['2', 'd1', 'd2', 's1']);
    expect(sections.user.map((a) => a.id)).toEqual(['1']);
    expect(sections.dated).toEqual([]);
    expect(sections.smart).toEqual([]);
  });

  it('置頂的相簿取消勾選後仍留在原位，不會突然跳走', () => {
    const albums = [album('1', 'Family', 2), album('2', 'Travel', 5)];

    const sections = buildAlbumSections(albums, new Set(), new Set(['2']));

    expect(sections.pinned.map((a) => a.id)).toEqual(['2']);
    expect(sections.user.map((a) => a.id)).toEqual(['1']);
  });

  it('新勾選的相簿留在原本的組，不移到最前面', () => {
    const albums = [album('1', 'Family', 2), album('2', 'Travel', 5)];

    const sections = buildAlbumSections(albums, new Set(['1']), new Set());

    expect(sections.pinned).toEqual([]);
    expect(sections.user.map((a) => a.id)).toEqual(['1', '2']);
  });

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

  it('年月命名的相簿另外分一組，新的在前', () => {
    const albums = [album('1', 'Star', 3), album('2', '2023-12', 4), album('3', '2024年5月', 2), album('4', 'Family', 1)];

    const sections = buildAlbumSections(albums, new Set());

    expect(sections.user.map((a) => a.id)).toEqual(['4', '1']);
    expect(sections.dated.map((a) => a.id)).toEqual(['3', '2']);
  });

  it('智慧相簿即使名稱像年月也留在系統相簿', () => {
    const sections = buildAlbumSections([album('s', '2024', 3, 'smart')], new Set());

    expect(sections.smart.map((a) => a.id)).toEqual(['s']);
    expect(sections.dated).toEqual([]);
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
  it('找出名稱重複的相簿名稱（Google 相簿會出現同名相簿）', () => {
    const duplicates = findDuplicateTitles([album('1', '旅行', 1), album('2', '旅行', 2), album('3', '家人', 1)]);

    expect([...duplicates]).toEqual(['旅行']);
  });

  it('前後空白不同也視為同名', () => {
    const duplicates = findDuplicateTitles([album('1', '旅行', 1), album('2', ' 旅行 ', 1)]);

    expect([...duplicates]).toEqual(['旅行']);
  });
});
