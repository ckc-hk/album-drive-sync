import { AbortedError, isAbortedError, sleep } from '../sleep';

describe('sleep', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('時間到後完成', async () => {
    const done = jest.fn();
    const promise = sleep(1000).then(done);

    jest.advanceTimersByTime(999);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    await promise;
    expect(done).toHaveBeenCalled();
  });

  it('等待中按停止會立刻以 AbortedError 結束', async () => {
    const controller = new AbortController();
    const promise = sleep(90_000, controller.signal);

    controller.abort();

    await expect(promise).rejects.toBeInstanceOf(AbortedError);
  });

  it('已經停止時不等待，直接結束', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(sleep(1000, controller.signal)).rejects.toBeInstanceOf(AbortedError);
  });
});

describe('isAbortedError', () => {
  it('只認 AbortedError', () => {
    expect(isAbortedError(new AbortedError())).toBe(true);
    expect(isAbortedError(new Error('x'))).toBe(false);
  });
});
