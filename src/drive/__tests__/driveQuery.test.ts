import {
  childFoldersQuery,
  filesWithAppPropertyQuery,
  folderByAppPropertyQuery,
  folderByNameQuery,
  quoteQueryValue,
} from '../driveQuery';

describe('folderByAppPropertyQuery', () => {
  it('用自訂屬性找父資料夾底下的資料夾（不受改名影響）', () => {
    expect(folderByAppPropertyQuery('adsAlbumId', "a'b", 'root1')).toBe(
      "mimeType = 'application/vnd.google-apps.folder' and 'root1' in parents and trashed = false" +
        " and appProperties has { key='adsAlbumId' and value='a\\'b' }",
    );
  });
});

describe('filesWithAppPropertyQuery', () => {
  it('列出資料夾內帶有指定自訂屬性的檔案', () => {
    expect(filesWithAppPropertyQuery('folder1', 'adsAlbumId', 'x')).toBe(
      "'folder1' in parents and trashed = false and appProperties has { key='adsAlbumId' and value='x' }",
    );
  });
});

describe('quoteQueryValue', () => {
  it('用單引號包起來', () => {
    expect(quoteQueryValue('旅行')).toBe("'旅行'");
  });

  it('跳脫單引號（相簿名稱如 Mom\'s）', () => {
    expect(quoteQueryValue("Mom's")).toBe("'Mom\\'s'");
  });

  it('先跳脫反斜線，再跳脫單引號', () => {
    expect(quoteQueryValue("a\\'b")).toBe("'a\\\\\\'b'");
  });
});

describe('folderByNameQuery', () => {
  it('沒給父資料夾時找「我的雲端硬碟」根目錄', () => {
    expect(folderByNameQuery('相簿備份')).toBe(
      "mimeType = 'application/vnd.google-apps.folder' and name = '相簿備份' and 'root' in parents and trashed = false",
    );
  });

  it('指定父資料夾', () => {
    expect(folderByNameQuery("Mom's", 'abc')).toContain("name = 'Mom\\'s' and 'abc' in parents");
  });
});

describe('childFoldersQuery', () => {
  it('列出父資料夾底下未刪除的資料夾', () => {
    expect(childFoldersQuery('abc')).toBe(
      "mimeType = 'application/vnd.google-apps.folder' and 'abc' in parents and trashed = false",
    );
  });
});
