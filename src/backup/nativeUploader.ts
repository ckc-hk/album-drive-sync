import { File, UploadType } from 'expo-file-system';

import { PhotosApiError } from '../photos/photosClient';
import type { BackupDeps, UploadOptions } from './backupRunner';

const UPLOADS_URL = 'https://photoslibrary.googleapis.com/v1/uploads';

/**
 * 把檔案內容 POST 到 Google 相簿的 uploads 端點，回應本文就是 upload token（有效一天）。
 * 使用 iOS 背景上傳（URLSession background session）：App 被暫停時系統會繼續傳。
 * 照片與影片都用同一種上傳（raw）：檔案由系統從磁碟串流送出，不會整個讀進記憶體。
 * 失敗時整個重傳（Google 的續傳協定要多一次請求，而重試時本來就從頭開始）。
 * access token 有效約一小時；每批開始前才取，一批（最多約 1 GB）在這段時間內傳得完。
 * https://developers.google.com/photos/library/guides/upload-media
 */
async function upload(
  prepared: Parameters<BackupDeps['uploader']['upload']>[0],
  accessToken: string,
  options: UploadOptions = {},
): Promise<{ uploadToken: string }> {
  const result = await new File(prepared.localUri).upload(UPLOADS_URL, {
    httpMethod: 'POST',
    uploadType: UploadType.BINARY_CONTENT,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/octet-stream',
      'X-Goog-Upload-Content-Type': prepared.mimeType,
      'X-Goog-Upload-Protocol': 'raw',
    },
    sessionType: 'background',
    signal: options.signal,
    onProgress: options.onProgress ? ({ bytesSent }) => options.onProgress?.(bytesSent) : undefined,
  });

  if (result.status !== 200) {
    throw new PhotosApiError(result.status, result.body.slice(0, 500));
  }
  const uploadToken = result.body.trim();
  if (!uploadToken) throw new PhotosApiError(result.status, '上傳回應沒有 upload token');
  return { uploadToken };
}

export const nativeUploader: BackupDeps['uploader'] = { upload };
