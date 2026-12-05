import { createBackupStore } from '../backupStore';

describe('createBackupStore', () => {
  it('一開始是 idle，可以開始', () => {
    const store = createBackupStore();
    expect(store.getState()).toEqual({ kind: 'idle' });
    const controller = store.begin();
    expect(controller).not.toBeNull();
    expect(store.getState()).toEqual({ kind: 'running', progress: null, cancelling: false, retryAt: null });
  });

  it('已有備份在跑時不能再開始（畫面重建後也一樣）', () => {
    const store = createBackupStore();
    expect(store.begin()).not.toBeNull();
    expect(store.begin()).toBeNull();
  });

  it('結束後可以再開始', () => {
    const store = createBackupStore();
    const controller = store.begin();
    store.end(controller!, { kind: 'error', message: 'x' });
    expect(store.getState()).toEqual({ kind: 'error', message: 'x' });
    expect(store.begin()).not.toBeNull();
  });

  it('停止會中斷目前的備份並顯示正在停止', () => {
    const store = createBackupStore();
    const controller = store.begin()!;
    store.cancel();
    expect(controller.signal.aborted).toBe(true);
    expect(store.getState()).toMatchObject({ kind: 'running', cancelling: true });
  });

  it('更新進度時清掉等待重試的狀態', () => {
    const store = createBackupStore();
    store.begin();
    store.setRetryAt(1_000);
    expect(store.getState()).toMatchObject({ retryAt: 1_000 });
    store.setProgress({ phase: 'uploading' } as never);
    expect(store.getState()).toMatchObject({ retryAt: null, progress: { phase: 'uploading' } });
  });

  it('沒在跑時忽略進度與等待', () => {
    const store = createBackupStore();
    store.setProgress({ phase: 'uploading' } as never);
    store.setRetryAt(1_000);
    expect(store.getState()).toEqual({ kind: 'idle' });
  });

  it('狀態改變時通知訂閱者，取消訂閱後不再通知', () => {
    const store = createBackupStore();
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    store.begin();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.cancel();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reset 只在沒在跑時回到 idle', () => {
    const store = createBackupStore();
    const controller = store.begin()!;
    store.reset();
    expect(store.getState().kind).toBe('running');
    store.end(controller, { kind: 'error', message: 'x' });
    store.reset();
    expect(store.getState()).toEqual({ kind: 'idle' });
  });

  it('API 請求通知轉給目前註冊的監聽者（畫面重建後換成新的）', () => {
    const store = createBackupStore();
    const first = jest.fn();
    const second = jest.fn();
    store.setApiRequestListener(first);
    store.notifyApiRequest();
    store.setApiRequestListener(second);
    store.notifyApiRequest();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
