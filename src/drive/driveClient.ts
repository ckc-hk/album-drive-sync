import { FOLDER_MIME_TYPE, childFoldersQuery, folderByNameQuery } from './driveQuery';

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';

export type DriveFolder = {
  readonly id: string;
  readonly name: string;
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
  files?: { id: string; name: string }[];
  nextPageToken?: string;
};

export function createDriveClient(getAccessToken: GetAccessToken) {
  async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
    const token = await getAccessToken();
    const response = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      const body = await response.text();
      console.error('[drive] request failed', response.status, url, body);
      throw new DriveApiError(response.status, body);
    }
    return (await response.json()) as T;
  }

  async function listFolders(q: string): Promise<DriveFolder[]> {
    const folders: DriveFolder[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q,
        fields: 'nextPageToken, files(id, name)',
        pageSize: '100',
        spaces: 'drive',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const page = await request<FileListResponse>(`${DRIVE_FILES_URL}?${params.toString()}`);
      folders.push(...(page.files ?? []).map(({ id, name }) => ({ id, name })));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return folders;
  }

  async function findFolder(name: string, parentId?: string): Promise<DriveFolder | null> {
    const matches = await listFolders(folderByNameQuery(name, parentId));
    return matches[0] ?? null;
  }

  async function createFolder(name: string, parentId?: string): Promise<DriveFolder> {
    const created = await request<{ id: string; name: string }>(`${DRIVE_FILES_URL}?fields=id,name`, {
      method: 'POST',
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME_TYPE,
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    return { id: created.id, name: created.name };
  }

  /** 找同名資料夾，沒有才建立（drive.file 只看得到本 App 建立的資料夾）。 */
  async function ensureFolder(name: string, parentId?: string): Promise<DriveFolder> {
    return (await findFolder(name, parentId)) ?? createFolder(name, parentId);
  }

  async function listChildFolders(parentId: string): Promise<DriveFolder[]> {
    return listFolders(childFoldersQuery(parentId));
  }

  return { findFolder, createFolder, ensureFolder, listChildFolders };
}

export type DriveClient = ReturnType<typeof createDriveClient>;
