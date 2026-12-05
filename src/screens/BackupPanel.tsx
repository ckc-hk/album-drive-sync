import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { AlbumSummary } from '../albums/albumSelection';
import type { BackupProgress } from '../backup/backupRunner';
import { retryText } from '../backup/retryText';
import type { useBackup } from '../backup/useBackup';
import { Text } from './ThemedText';
import { type Colors, useThemedStyles } from './theme';

type Props = {
  backup: ReturnType<typeof useBackup>;
  selectedAlbums: readonly AlbumSummary[];
  signedIn: boolean;
  /** 已授權 Google 相簿 */
  photosAccess: boolean;
  /** 「包含影片」設定（在設定頁切換） */
  includeVideos: boolean;
};

const MB = 1024 * 1024;

/** 例：「・這一批 120/850 MB」；小於 1 MB 的批次不顯示 */
function bytesText(progress: BackupProgress): string {
  if (progress.batchBytesTotal < MB) return '';
  const sent = Math.floor(progress.batchBytesSent / MB);
  const total = Math.ceil(progress.batchBytesTotal / MB);
  return `・這一批 ${sent.toLocaleString()}/${total.toLocaleString()} MB`;
}

function progressText(progress: BackupProgress | null): string {
  if (!progress) return '準備中…';
  const album = `${progress.albumTitle}（第 ${progress.albumIndex + 1}/${progress.albumCount} 個相簿）`;
  if (progress.phase === 'listing') return `${album}：讀取清單…（照片多的相簿要等一下）`;
  if (progress.phase === 'preparing' && progress.albumDone === 0) return `${album}：準備中…`;
  return `${album}：${progress.albumDone}/${progress.albumPending}${bytesText(progress)}`;
}

/** 有 retryAt 時每秒更新一次目前時間（倒數用） */
function useRetryCountdown(retryAt: number | null): string | null {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (retryAt === null) return undefined;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // 馬上更新一次，不等一秒
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [retryAt]);
  return retryAt === null ? null : retryText(retryAt, now);
}

/** 畫面底部：開始備份、進度、取消、結果。 */
export function BackupPanel({
  backup,
  selectedAlbums,
  signedIn,
  photosAccess,
  includeVideos,
}: Props) {
  const styles = useThemedStyles(createStyles);
  const { state } = backup;
  const retry = useRetryCountdown(state.kind === 'running' ? state.retryAt : null);

  if (state.kind === 'running') {
    const p = state.progress;
    return (
      <View style={styles.panel}>
        <Text style={styles.title}>{state.cancelling ? '正在停止…' : '備份中'}</Text>
        <Text>{progressText(p)}</Text>
        {retry && !state.cancelling && <Text style={styles.warning}>{retry}</Text>}
        {p && (
          <Text style={styles.muted}>
            已上傳 {p.uploaded} 個・先前已備份 {p.alreadyBackedUp} 個{p.failed > 0 ? `・失敗 ${p.failed} 個` : ''}
          </Text>
        )}
        <Text style={styles.muted}>可以切到其他 App，這一批會在背景繼續傳；回來後接著下一批。</Text>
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
              上傳 {state.summary.uploaded} 個・先前已備份 {state.summary.alreadyBackedUp} 個
              {state.summary.failed.length > 0 ? `・失敗 ${state.summary.failed.length} 個` : ''}
            </Text>
            {state.summary.skippedVideos > 0 && (
              <Text style={styles.muted}>另有 {state.summary.skippedVideos} 部影片未備份（「包含影片」已關閉）。</Text>
            )}
            {state.summary.failed.slice(0, 3).map((f, index) => (
              <Text key={`${index}-${f.assetId ?? 'album'}`} style={styles.error} numberOfLines={2}>
                {f.albumTitle}：{f.message}
              </Text>
            ))}
            {state.summary.failed.length > 0 && <Text style={styles.muted}>再按一次開始會重試失敗的項目。</Text>}
          </>
        ) : (
          <>
            <Text style={styles.title}>備份中斷</Text>
            <Text style={styles.error}>{state.message}</Text>
          </>
        )}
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
      <Button
        label={`開始備份（${selectedAlbums.length} 個相簿${includeVideos ? '' : '・不含影片'}）`}
        onPress={() => backup.start(selectedAlbums.map(({ id, title }) => ({ id, title })), { includeVideos })}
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
  const styles = useThemedStyles(createStyles);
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

const createStyles = (colors: Colors) =>
  StyleSheet.create({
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
    warning: { color: colors.muted, fontSize: 13, fontWeight: '600' },
    button: { backgroundColor: colors.primary, paddingVertical: 14, borderRadius: 10, alignItems: 'center', marginTop: 6 },
    buttonSecondary: { backgroundColor: colors.pressed },
    buttonDim: { opacity: 0.5 },
    buttonText: { color: colors.onPrimary, fontSize: 17, fontWeight: '600' },
    buttonTextSecondary: { color: colors.primary },
  });
