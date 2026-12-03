import { describePhotoAccess } from '../photoAccess';

describe('describePhotoAccess', () => {
  it('尚未詢問過', () => {
    expect(describePhotoAccess({ status: 'undetermined', granted: false, canAskAgain: true })).toBe('undetermined');
  });

  it('完整授權', () => {
    expect(describePhotoAccess({ status: 'granted', granted: true, canAskAgain: true, accessPrivileges: 'all' })).toBe(
      'full',
    );
  });

  it('只授權選取的照片', () => {
    expect(
      describePhotoAccess({ status: 'granted', granted: true, canAskAgain: true, accessPrivileges: 'limited' }),
    ).toBe('limited');
  });

  it('拒絕後還能再問', () => {
    expect(describePhotoAccess({ status: 'denied', granted: false, canAskAgain: true })).toBe('undetermined');
  });

  it('拒絕且不能再問，只能去設定開啟', () => {
    expect(describePhotoAccess({ status: 'denied', granted: false, canAskAgain: false })).toBe('denied');
  });

  it('尚未取得權限資訊', () => {
    expect(describePhotoAccess(null)).toBe('loading');
  });
});
