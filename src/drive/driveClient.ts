import {
  FOLDER_MIME_TYPE,
  childFoldersQuery,
  filesWithAppPropertyQuery,
  folderByAppPropertyQuery,
  folderByNameQuery,
} from './driveQuery';

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

export type DriveFolder = {
  readonly id: string;
  readonly name: string;
};

export type DriveFile = {
  readonly id: string;
  readonly name: string;
  readonly appProperties: Readonly<Record<string, string>>;
};

export type NewFileMetadata = {
  readonly name: string;
  readonly parentId: string;
  readonly mimeType: string;
  readonly appProperties: Readonly<Record<string, string>>;
  /** 照片拍攝時間（ISO 8601）；設成 Drive 檔案的建立時間，方便依時間排序 */
  readonly createdTime?: string;
};

export class DriveApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Drive API 錯誤 ${status}`);
    this.name = 'DriveApiError';
  }
}

export type GetAccessToken = () => Promise<string>;

type FileListResponse = {
  files?: { id: string; name: string; appProperties?: Record<string, string> }[];
  nextPageToken?: string;
};

export function createDriveClient(getAccessToken: GetAccessToken) {
  async function send(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await getAccessToken();
    const response = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      const body = await response.text();
      console.error('[drive] request failed', response.status, url, body);
      throw new DriveApiError(response.status, body);
    }
    return response;
  }

  async function sendJson<T>(url: string, init: RequestInit = {}): Promise<T> {
    return (await (await send(url, init)).json()) as T;
  }

  async function listFiles(q: string, pageSize = 1000): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q,
        fields: 'nextPageToken, files(id, name, appProperties)',
        pageSize: String(pageSize),
        spaces: 'drive',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const page = await sendJson<FileListResponse>(`${DRIVE_FILES_URL}?${params.toString()}`);
      files.push(
        ...(page.files ?? []).map(({ id, name, appProperties }) => ({ id, name, appProperties: appProperties ?? {} })),
      );
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }

  const toFolder = ({ id, name }: { id: string; name: string }): DriveFolder => ({ id, name });

  async function findFolder(name: string, parentId?: string): Promise<DriveFolder | null> {
    const [match] = await listFiles(folderByNameQuery(name, parentId), 10);
    return match ? toFolder(match) : null;
  }

  async function findFolderByAppProperty(key: string, value: string, parentId: string): Promise<DriveFolder | null> {
    const [match] = await listFiles(folderByAppPropertyQuery(key, value, parentId), 10);
    return match ? toFolder(match) : null;
  }

  async function createFolder(
    name: string,
    parentId?: string,
    appProperties?: Readonly<Record<string, string>>,
  ): Promise<DriveFolder> {
    const created = await sendJson<{ id: string; name: string }>(`${DRIVE_FILES_URL}?fields=id,name`, {
      method: 'POST',
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME_TYPE,
        ...(parentId ? { parents: [parentId] } : {}),
        ...(appProperties ? { appProperties } : {}),
      }),
    });
    return toFolder(created);
  }

  /** 找同名資料夾，沒有才建立（drive.file 只看得到本 App 建立的資料夾）。 */
  async function ensureFolder(name: string, parentId?: string): Promise<DriveFolder> {
    return (await findFolder(name, parentId)) ?? createFolder(name, parentId);
  }

  async function listChildFolders(parentId: string): Promise<DriveFolder[]> {
    return (await listFiles(childFoldersQuery(parentId))).map(toFolder);
  }

  async function listFilesWithAppProperty(folderId: string, key: string, value: string): Promise<DriveFile[]> {
    return listFiles(filesWithAppPropertyQuery(folderId, key, value));
  }

  /**
   * 建立續傳上傳（resumable upload）工作階段，回傳 session URI。
   * 之後把檔案內容 PUT 到這個 URI 即可（不需要再帶 access token），有效期一週。
   * https://developers.google.com/workspace/drive/api/guides/manage-uploads#resumable
   */
  async function createResumableSession(metadata: NewFileMetadata, sizeBytes: number): Promise<string> {
    const response = await send(`${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'X-Upload-Content-Type': metadata.mimeType,
        'X-Upload-Content-Length': String(sizeBytes),
      },
      body: JSON.stringify({
        name: metadata.name,
        parents: [metadata.parentId],
        mimeType: metadata.mimeType,
        appProperties: metadata.appProperties,
        ...(metadata.createdTime ? { createdTime: metadata.createdTime } : {}),
      }),
    });
    const location = response.headers.get('Location') ?? response.headers.get('location');
    if (!location) throw new DriveApiError(response.status, '續傳回應缺少 Location header');
    return location;
  }

  return {
    findFolder,
    findFolderByAppProperty,
    createFolder,
    ensureFolder,
    listChildFolders,
    listFilesWithAppProperty,
    createResumableSession,
  };
}

export type DriveClient = ReturnType<typeof createDriveClient>;
