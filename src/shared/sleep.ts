/** 使用者按「停止」時，等待中的重試被中斷。不算失敗。 */
export class AbortedError extends Error {
  constructor() {
    super('已停止');
    this.name = 'AbortedError';
  }
}

export function isAbortedError(error: unknown): boolean {
  return error instanceof AbortedError;
}

/** 可被取消訊號中斷的等待；中斷時以 AbortedError 結束。 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AbortedError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AbortedError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 訊號中斷時立刻以 AbortedError 結束，不等 promise 本身（有些原生操作不理會取消）。
 * promise 之後才結束的結果會被忽略。
 */
export function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    promise.catch(() => undefined); // 結果已不需要，避免未處理的錯誤
    return Promise.reject(new AbortedError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new AbortedError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}
