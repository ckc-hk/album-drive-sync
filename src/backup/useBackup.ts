import { useCallback, useEffect, useRef, useState } from 'react';

import { getAccessToken } from '../auth/googleAuth';
import { getDatabase } from '../db/database';
import { createPhotosClient } from '../photos/photosClient';
import { sleep } from '../shared/sleep';
import { createSqliteBackupRecords } from './backupRecords';
import { type AlbumToBackUp, type BackupProgress, type BackupSummary, runBackup } from './backupRunner';
import { clearStaleUploadFiles, freeDiskBytes, nativeMedia } from './nativeMedia';
import { nativeUploader } from './nativeUploader';

/**
 * 一批同時交給 iOS 背景上傳的張數。越大，App 切到背景後能繼續傳的越多，
 * 但暫存空間也越大（每張照片先複製一份）。也要在 access token 的一小時效期內傳完。
 */
export const UPLOAD_BATCH_SIZE = 25;

const GIB = 1024 * 1024 * 1024;
/** 一批的總大小上限：影片大，不必湊滿張數就先送出；也限制暫存空間 */
const MAX_BATCH_BYTES = 1 * GIB;
/** 至少保留的剩餘空間：低於這個值就先送出手上這批，仍不足就停止 */
const MIN_FREE_BYTES = 1 * GIB;

export type StartOptions = {
  /** 一般影片是否備份（Live Photo 的短片一律備份） */
  readonly includeVideos: boolean;
};

export type BackupState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running'; readonly progress: BackupProgress | null; readonly cancelling: boolean }
  | { readonly kind: 'finished'; readonly summary: BackupSummary }
  | { readonly kind: 'error'; readonly message: string };

/** onApiRequest：每送出一次 Google 相簿 API 請求（含檔案上傳）呼叫一次，用來估算每日用量 */
export function useBackup(onApiRequest: () => void) {
  const [state, setState] = useState<BackupState>({ kind: 'idle' });
  const controllerRef = useRef<AbortController | null>(null);
  const onApiRequestRef = useRef(onApiRequest);
  useEffect(() => {
    onApiRequestRef.current = onApiRequest;
  }, [onApiRequest]);

  const start = useCallback(async (albums: readonly AlbumToBackUp[], { includeVideos }: StartOptions) => {
    if (controllerRef.current) return; // 已在執行
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ kind: 'running', progress: null, cancelling: false });

    let records: ReturnType<typeof createSqliteBackupRecords> | null = null;
    let runId: number | null = null;
    try {
      records = createSqliteBackupRecords(await getDatabase());
      runId = await records.startRun();
      console.log(`[backup] start run ${runId} (includeVideos=${includeVideos}): ${albums.map((a) => a.title).join('、')}`);
      clearStaleUploadFiles();
      const summary = await runBackup(
        albums,
        {
          batchSize: UPLOAD_BATCH_SIZE,
          maxBatchBytes: MAX_BATCH_BYTES,
          includeVideos,
          freeDiskBytes,
          minFreeBytes: MIN_FREE_BYTES,
          getAccessToken,
          now: Date.now,
          sleep,
          // 按停止時中斷 429 等待（不必等滿 30～60 秒）
          photos: createPhotosClient(getAccessToken, {
            signal: controller.signal,
            onRequest: () => onApiRequestRef.current(),
          }),
          media: nativeMedia,
          uploader: {
            upload: (prepared, accessToken, uploadOptions) => {
              onApiRequestRef.current();
              return nativeUploader.upload(prepared, accessToken, uploadOptions);
            },
          },
          records,
        },
        {
          signal: controller.signal,
          onProgress: (progress) =>
            setState((prev) => (prev.kind === 'running' ? { ...prev, progress } : prev)),
        },
      );
      console.log(
        `[backup] run ${runId} ${summary.cancelled ? 'cancelled' : 'completed'}: ` +
          `uploaded=${summary.uploaded} already=${summary.alreadyBackedUp} failed=${summary.failed.length} ` +
          `skippedVideos=${summary.skippedVideos}` +
          (summary.stoppedReason ? ` stopped=${summary.stoppedReason}` : ''),
      );
      summary.failed.slice(0, 10).forEach((f) => console.log(`[backup] failed ${f.albumTitle} ${f.assetId}: ${f.message}`));
      setState({ kind: 'finished', summary });
      // 歷史紀錄寫入失敗不影響已完成的備份結果
      await records
        .finishRun(runId, {
          status: summary.cancelled ? 'cancelled' : 'completed',
          uploaded: summary.uploaded,
          failed: summary.failed.length,
        })
        .catch((error: unknown) => console.warn('[backup] finishRun failed', error));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[backup] run failed', error);
      if (records && runId !== null) {
        await records.finishRun(runId, { status: 'failed', uploaded: 0, failed: 0, message }).catch(() => undefined);
      }
      setState({ kind: 'error', message });
    } finally {
      controllerRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    setState((prev) => (prev.kind === 'running' ? { ...prev, cancelling: true } : prev));
  }, []);

  const reset = useCallback(() => setState({ kind: 'idle' }), []);

  return { state, start, cancel, reset };
}
