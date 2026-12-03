import { File, UploadType } from 'expo-file-system';

import { DriveApiError } from '../drive/driveClient';
import type { BackupDeps } from './backupRunner';

/**
 * 把檔案內容 PUT 到 Drive 的續傳 session URI。
 * 使用 iOS 背景上傳（URLSession background session）：App 被暫停時系統會繼續傳。
 * session URI 本身就是授權，不需要再帶 access token（也就不怕 token 在背景過期）。
 */
async function upload(
  sessionUri: string,
  prepared: Parameters<BackupDeps['uploader']['upload']>[1],
  signal?: AbortSignal,
): Promise<{ fileId: string }> {
  const result = await new File(prepared.localUri).upload(sessionUri, {
    httpMethod: 'PUT',
    uploadType: UploadType.BINARY_CONTENT,
    headers: { 'Content-Type': prepared.mimeType },
    sessionType: 'background',
    signal,
  });

  if (result.status !== 200 && result.status !== 201) {
    throw new DriveApiError(result.status, result.body.slice(0, 500));
  }
  try {
    const body = JSON.parse(result.body) as { id?: string };
    if (!body.id) throw new Error('missing id');
    return { fileId: body.id };
  } catch {
    throw new DriveApiError(result.status, `無法解析上傳結果：${result.body.slice(0, 200)}`);
  }
}

export const nativeUploader: BackupDeps['uploader'] = { upload };
