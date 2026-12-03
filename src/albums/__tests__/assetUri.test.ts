import { toPhotoLibraryUri } from '../assetUri';

describe('toPhotoLibraryUri', () => {
  it('已經是 ph:// 就原樣回傳', () => {
    expect(toPhotoLibraryUri('ph://ABC/L0/001')).toBe('ph://ABC/L0/001');
  });

  it('只有 localIdentifier 時補上 ph://', () => {
    expect(toPhotoLibraryUri('ABC/L0/001')).toBe('ph://ABC/L0/001');
  });
});
