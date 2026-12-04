import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { AlbumSummary } from '../albums/albumSelection';
import type { BackupProgress } from '../backup/backupRunner';
import { UPLOAD_BATCH_SIZE, type useBackup } from '../backup/useBackup';
import { DAILY_REQUEST_LIMIT, estimateRemainingPhotos } from '../quota/apiUsage';
import { colors } from './theme';

type Props = {
  backup: ReturnType<typeof useBackup>;
  selectedAlbums: readonly AlbumSummary[];
  signedIn: boolean;
  /** 已授權 Google 相簿 */
  photosAccess: boolean;
  /** 今天（太平洋時間）本機送出的 API 請求數 */
  usedToday: number;
};

function progressText(progress: BackupProgress | null): string {
  if (!progress) return '準備中…';
  const album = `${progress.albumTitle}（第 ${progress.albumIndex + 1}/${progress.albumCount} 個相簿）`;
  if (progress.phase === 'listing') return `${album}：讀取照片清單…（照片多的相簿要等一下）`;
  if (progress.phase === 'preparing') return `${album}：檢查已備份的照片…`;
  return `${album}：${progress.albumDone}/${progress.albumPending}`;
}

/** 例：今天已用約 1,234 / 10,000 次請求・約可再傳 8,428 張 */
function usageText(usedToday: number): string {
  const remaining = estimateRemainingPhotos(usedToday, UPLOAD_BATCH_SIZE);
  return (
    `今天已用約 ${usedToday.toLocaleString()} / ${DAILY_REQUEST_LIMIT.toLocaleString()} 次 Google 相簿請求` +
    `・約可再傳 ${remaining.toLocaleString()} 張（太平洋時間午夜重置）`
  );
}

/** 畫面底部：開始備份、進度、取消、結果。 */
export function BackupPanel({ backup, selectedAlbums, signedIn, photosAccess, usedToday }: Props) {
  const { state } = backup;

  if (state.kind === 'running') {
    const p = state.progress;
    return (
      <View style={styles.panel}>
        <Text style={styles.title}>{state.cancelling ? '正在停止（等這一批傳完）…' : '備份中'}</Text>
        <Text>{progressText(p)}</Text>
        {p && (
          <Text style={styles.muted}>
            已上傳 {p.uploaded} 張・先前已備份 {p.alreadyBackedUp} 張{p.failed > 0 ? `・失敗 ${p.failed} 張` : ''}
          </Text>
        )}
        <Text style={styles.muted}>{usageText(usedToday)}</Text>
        <Text style={styles.muted}>可以切到其他 App；這一批會在背景繼續傳，回來 App 後才會放進 Google 相簿並接著下一批。</Text>
        {!state.cancelling && <Button label="停止" onPress={backup.cancel} kind="secondary" />}
      </View>
    );
  }

  if (state.kind === 'finished' || state.kind === 'error') {
    return (
      <View style={styles.panel}>
        {state.kind === 'finished' ? (
          <>
            <Text style={styles.title}>
              {state.summary.stoppedReason ? '暫停備份' : state.summary.cancelled ? '已停止' : '備份完成'}
            </Text>
            {state.summary.stoppedReason && <Text style={styles.error}>{state.summary.stoppedReason}</Text>}
            <Text>
              上傳 {state.summary.uploaded} 張・先前已備份 {state.summary.alreadyBackedUp} 張
              {state.summary.failed.length > 0 ? `・失敗 ${state.summary.failed.length} 張` : ''}
            </Text>
            {state.summary.skippedVideos > 0 && (
              <Text style={styles.muted}>另有 {state.summary.skippedVideos} 部影片未備份（目前只備份照片）。</Text>
            )}
            {state.summary.failed.slice(0, 3).map((f, index) => (
              <Text key={`${index}-${f.assetId ?? 'album'}`} style={styles.error} numberOfLines={2}>
                {f.albumTitle}：{f.message}
              </Text>
            ))}
            {state.summary.failed.length > 0 && <Text style={styles.muted}>再按一次開始會重試失敗的照片。</Text>}
          </>
        ) : (
          <>
            <Text style={styles.title}>備份中斷</Text>
            <Text style={styles.error}>{state.message}</Text>
          </>
        )}
        <Text style={styles.muted}>{usageText(usedToday)}</Text>
        <Button label="完成" onPress={backup.reset} kind="secondary" />
      </View>
    );
  }

  const disabledReason = !signedIn
    ? '請先登入 Google'
    : !photosAccess
      ? '請先授權 Google 相簿'
      : selectedAlbums.length === 0
        ? '請先勾選相簿'
        : null;
  return (
    <View style={styles.panel}>
      {disabledReason && <Text style={styles.muted}>{disabledReason}</Text>}
      {signedIn && <Text style={styles.muted}>{usageText(usedToday)}</Text>}
      <Button
        label={`開始備份（${selectedAlbums.length} 個相簿）`}
        onPress={() => backup.start(selectedAlbums.map(({ id, title }) => ({ id, title })))}
        disabled={disabledReason !== null}
      />
    </View>
  );
}

function Button({
  label,
  onPress,
  disabled,
  kind = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  kind?: 'primary' | 'secondary';
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        kind === 'secondary' && styles.buttonSecondary,
        (pressed || disabled) && styles.buttonDim,
      ]}
    >
      <Text style={[styles.buttonText, kind === 'secondary' && styles.buttonTextSecondary]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: 6,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  title: { fontSize: 17, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, fontSize: 13 },
  button: { backgroundColor: colors.primary, paddingVertical: 14, borderRadius: 10, alignItems: 'center', marginTop: 6 },
  buttonSecondary: { backgroundColor: colors.pressed },
  buttonDim: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  buttonTextSecondary: { color: colors.primary },
});
