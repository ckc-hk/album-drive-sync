// 備份狀態放在模組層級（不放在元件 state）：
// 畫面重建（開發時 Fast Refresh、元件重新掛載）後，新畫面仍看得到同一個進行中的備份，
// 也不能再開始第二個。這個檔案盡量少改：被編輯時 Fast Refresh 會重新執行它，狀態就會重設。

import type { BackupProgress, BackupSummary } from './backupRunner';

export type BackupState =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'running';
      readonly progress: BackupProgress | null;
      readonly cancelling: boolean;
      /** 正在等待重試：預計重試的時間（毫秒，Date.now 基準）；沒在等時為 null */
      readonly retryAt: number | null;
    }
  | { readonly kind: 'finished'; readonly summary: BackupSummary }
  | { readonly kind: 'error'; readonly message: string };

type EndState = Extract<BackupState, { kind: 'finished' | 'error' }>;

export function createBackupStore() {
  let state: BackupState = { kind: 'idle' };
  let controller: AbortController | null = null;
  let apiRequestListener: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const set = (next: BackupState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const updateRunning = (patch: (prev: Extract<BackupState, { kind: 'running' }>) => BackupState) => {
    if (state.kind === 'running') set(patch(state));
  };

  return {
    getState: (): BackupState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** 開始一次備份；已有備份在跑時回傳 null */
    begin(): AbortController | null {
      if (controller) return null;
      controller = new AbortController();
      set({ kind: 'running', progress: null, cancelling: false, retryAt: null });
      return controller;
    },
    /** 結束這次備份（只有開始它的人能結束） */
    end(owner: AbortController, result: EndState) {
      if (controller !== owner) return;
      controller = null;
      set(result);
    },
    cancel() {
      controller?.abort();
      updateRunning((prev) => ({ ...prev, cancelling: true }));
    },
    setProgress(progress: BackupProgress) {
      updateRunning((prev) => ({ ...prev, progress, retryAt: null }));
    },
    setRetryAt(retryAt: number | null) {
      updateRunning((prev) => ({ ...prev, retryAt }));
    },
    /** 清掉結果畫面；備份中不動作 */
    reset() {
      if (state.kind !== 'running') set({ kind: 'idle' });
    },
    setApiRequestListener(listener: (() => void) | null) {
      apiRequestListener = listener;
    },
    notifyApiRequest() {
      apiRequestListener?.();
    },
  };
}

export type BackupStore = ReturnType<typeof createBackupStore>;

/** 整個 App 共用一個：同時只會有一個備份 */
export const backupStore = createBackupStore();
