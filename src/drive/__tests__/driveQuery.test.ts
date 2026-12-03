import { childFoldersQuery, folderByNameQuery, quoteQueryValue } from '../driveQuery';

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
