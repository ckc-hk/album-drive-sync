import { albumBackupStatus } from '../backupStatus';

describe('albumBackupStatus', () => {
  it('從沒備份過、也沒勾選：不顯示', () => {
    expect(albumBackupStatus(120, 0, false)).toEqual({ kind: 'none' });
  });

  it('勾選了但還沒備份過：全部都未備份', () => {
    expect(albumBackupStatus(120, 0, true)).toEqual({ kind: 'pending', count: 120 });
  });

  it('備份過一部分：顯示還差幾個', () => {
    expect(albumBackupStatus(120, 90, false)).toEqual({ kind: 'pending', count: 30 });
  });

  it('全部備份了', () => {
    expect(albumBackupStatus(120, 120, true)).toEqual({ kind: 'done' });
  });

  it('紀錄比相簿多（照片從相簿移除了）也算全部備份', () => {
    expect(albumBackupStatus(100, 110, true)).toEqual({ kind: 'done' });
  });

  it('空相簿不顯示', () => {
    expect(albumBackupStatus(0, 0, true)).toEqual({ kind: 'none' });
  });
});
