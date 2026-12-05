/** 例：「Google 要求稍候或網路中斷，25 秒後自動重試…」；倒數到 0 時顯示重試中 */
export function retryText(retryAt: number, now: number): string {
  const seconds = Math.ceil((retryAt - now) / 1000);
  if (seconds <= 0) return '重試中…';
  return `Google 要求稍候或網路中斷，${seconds} 秒後自動重試…`;
}
