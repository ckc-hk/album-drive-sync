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
