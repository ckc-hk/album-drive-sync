// Drive API 搜尋語法（files.list 的 q 參數）的組字工具，純函式。
// 語法說明：https://developers.google.com/workspace/drive/api/guides/search-files

export const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

/** 字串值用單引號包起來，裡面的反斜線與單引號要跳脫。 */
export function quoteQueryValue(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** 找某個父資料夾底下、指定名稱、未在垃圾桶的資料夾。parentId 省略時找「我的雲端硬碟」根目錄。 */
export function folderByNameQuery(name: string, parentId?: string): string {
  const parent = parentId ?? 'root';
  return [
    `mimeType = ${quoteQueryValue(FOLDER_MIME_TYPE)}`,
    `name = ${quoteQueryValue(name)}`,
    `${quoteQueryValue(parent)} in parents`,
    'trashed = false',
  ].join(' and ');
}

function appPropertyClause(key: string, value: string): string {
  return `appProperties has { key=${quoteQueryValue(key)} and value=${quoteQueryValue(value)} }`;
}

/** 用自訂屬性（例如相簿 id）找父資料夾底下的資料夾；使用者改了資料夾名稱也找得到。 */
export function folderByAppPropertyQuery(key: string, value: string, parentId: string): string {
  return [childFoldersQuery(parentId), appPropertyClause(key, value)].join(' and ');
}

/** 列出資料夾內帶有指定自訂屬性的檔案（用來查哪些照片已上傳）。 */
export function filesWithAppPropertyQuery(folderId: string, key: string, value: string): string {
  return [`${quoteQueryValue(folderId)} in parents`, 'trashed = false', appPropertyClause(key, value)].join(' and ');
}

/** 列出某個父資料夾底下所有未刪除的子資料夾。 */
export function childFoldersQuery(parentId: string): string {
  return [
    `mimeType = ${quoteQueryValue(FOLDER_MIME_TYPE)}`,
    `${quoteQueryValue(parentId)} in parents`,
    'trashed = false',
  ].join(' and ');
}
