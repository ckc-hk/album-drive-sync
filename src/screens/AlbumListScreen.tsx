import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, View } from 'react-native';

import { useAlbumCover } from '../albums/albumCover';
import type { AlbumSummary } from '../albums/albumSelection';
import { albumBackupStatus } from '../albums/backupStatus';
import type { useAlbumSelection } from '../albums/useAlbumSelection';
import { Text } from './ThemedText';
import { type Colors, useThemedStyles } from './theme';

type AlbumSelectionState = ReturnType<typeof useAlbumSelection>;

type AlbumSection = {
  key: string;
  title: string;
  data: readonly AlbumSummary[];
  collapsible?: boolean;
  total?: number;
};

type Props = {
  state: AlbumSelectionState;
  /** 備份進行中時不能改勾選 */
  locked?: boolean;
  /** 每個相簿已備份的項目數（本機紀錄） */
  backedUpCounts: ReadonlyMap<string, number>;
};

export function AlbumListScreen({ state, locked, backedUpCounts }: Props) {
  const styles = useThemedStyles(createStyles);
  const [datedExpanded, setDatedExpanded] = useState(false);

  if (state.access === 'loading') {
    return <ActivityIndicator style={styles.center} />;
  }

  if (state.access === 'undetermined') {
    return (
      <Notice
        text="需要讀取相簿，才能列出要備份的相簿。"
        action="允許讀取相簿"
        onPress={() => state.requestPermission()}
      />
    );
  }

  if (state.access === 'denied') {
    return (
      <Notice
        text="已拒絕讀取相簿。請到「設定 → 相簿備份 → 照片」改為「完整取用」。"
        action="打開設定"
        onPress={state.openSettings}
      />
    );
  }

  const datedSelected = state.sections.dated.filter((album) => state.selectedIds.has(album.id)).length;
  const sections: AlbumSection[] = [
    { key: 'pinned', title: '上次勾選的相簿', data: state.sections.pinned },
    { key: 'user', title: '我的相簿', data: state.sections.user },
    { key: 'smart', title: '系統相簿', data: state.sections.smart },
    {
      key: 'dated',
      title: `按年月的相簿（${state.sections.dated.length}${datedSelected > 0 ? `，已勾選 ${datedSelected}` : ''}）`,
      // 預設收合，點標題展開
      data: datedExpanded ? state.sections.dated : [],
      collapsible: true,
      total: state.sections.dated.length,
    },
  ].filter((section) => (section.total ?? section.data.length) > 0);

  return (
    <SectionList
      sections={sections}
      keyExtractor={(album) => album.id}
      refreshing={state.loading}
      onRefresh={state.reloadAlbums}
      contentContainerStyle={styles.listContent}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.summary}>已勾選 {state.selectedIds.size} 個相簿</Text>
          {state.access === 'limited' && (
            <Banner
              text="目前只允許存取「選取的照片」，相簿內未選取的照片不會備份。"
              action="選擇更多照片"
              onPress={state.pickMorePhotos}
            />
          )}
          {state.missingAlbums.length > 0 && (
            <Banner
              text={`找不到之前勾選的相簿：${state.missingAlbums.map((a) => a.title).join('、')}`}
              action="從勾選中移除"
              onPress={() => state.forgetMissing(state.missingAlbums.map((a) => a.id))}
            />
          )}
          {state.duplicateTitles.size > 0 && (
            <Banner text={`有相簿同名：${[...state.duplicateTitles].join('、')}。Google 相簿裡會各有一本同名相簿。`} />
          )}
          {state.error && <Text style={styles.error}>{state.error}</Text>}
        </View>
      }
      ListEmptyComponent={
        state.loading ? undefined : <Text style={styles.empty}>沒有找到含照片的相簿</Text>
      }
      stickySectionHeadersEnabled
      renderSectionHeader={({ section }) =>
        section.collapsible ? (
          <Pressable onPress={() => setDatedExpanded((v) => !v)} accessibilityRole="button">
            <Text style={styles.sectionTitle}>
              {datedExpanded ? '▾' : '▸'} {section.title}
            </Text>
          </Pressable>
        ) : (
          <Text style={styles.sectionTitle}>{section.title}</Text>
        )
      }
      renderItem={({ item }) => (
        <AlbumRow
          album={item}
          selected={state.selectedIds.has(item.id)}
          backedUp={backedUpCounts.get(item.id) ?? 0}
          coverVersion={state.coverVersion}
          onToggle={() => {
            if (!locked) state.toggle(item);
          }}
        />
      )}
    />
  );
}

const THUMB_SIZE = 52;

function AlbumRow({
  album,
  selected,
  backedUp,
  coverVersion,
  onToggle,
}: {
  album: AlbumSummary;
  selected: boolean;
  backedUp: number;
  coverVersion: number;
  onToggle: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const coverUri = useAlbumCover(album.id, coverVersion);
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={[styles.checkbox, selected && styles.checkboxOn]}>
        {selected && <Text style={styles.checkmark}>✓</Text>}
      </View>
      {coverUri ? (
        // ph:// 只能用 expo-image 顯示（RN 內建 Image 不支援）
        <Image source={{ uri: coverUri }} style={styles.thumb} contentFit="cover" recyclingKey={album.id} transition={100} />
      ) : (
        <View style={[styles.thumb, styles.thumbEmpty]} />
      )}
      <Text style={styles.rowTitle} numberOfLines={1}>
        {album.title}
      </Text>
      <View style={styles.rowRight}>
        <Text style={styles.rowCount}>{album.assetCount}</Text>
        <BackupStatusText assetCount={album.assetCount} backedUp={backedUp} selected={selected} />
      </View>
    </Pressable>
  );
}

/** 「未備份 30」或「✓ 已備份」；從沒備份過、也沒勾選的相簿不顯示 */
function BackupStatusText({ assetCount, backedUp, selected }: { assetCount: number; backedUp: number; selected: boolean }) {
  const styles = useThemedStyles(createStyles);
  const status = albumBackupStatus(assetCount, backedUp, selected);
  if (status.kind === 'none') return null;
  if (status.kind === 'done') return <Text style={styles.statusDone}>✓ 已備份</Text>;
  return <Text style={styles.statusPending}>未備份 {status.count.toLocaleString()}</Text>;
}

function Notice({ text, action, onPress }: { text: string; action: string; onPress: () => void }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeText}>{text}</Text>
      <Pressable onPress={onPress} style={styles.primaryButton}>
        <Text style={styles.primaryButtonText}>{action}</Text>
      </Pressable>
    </View>
  );
}

function Banner({ text, action, onPress }: { text: string; action?: string; onPress?: () => void }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.banner}>
      <Text style={styles.bannerText}>{text}</Text>
      {action && onPress && (
        <Pressable onPress={onPress}>
          <Text style={styles.bannerAction}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

const createStyles = (colors: Colors) =>
  StyleSheet.create({
    center: { flex: 1 },
    listContent: { paddingBottom: 40 },
    header: { gap: 8, paddingHorizontal: 20, paddingBottom: 8 },
    summary: { fontSize: 15, color: colors.muted },
    error: { color: colors.danger },
    empty: { textAlign: 'center', color: colors.muted, marginTop: 40 },
    sectionTitle: {
      backgroundColor: colors.background,
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 6,
      fontSize: 13,
      fontWeight: '600',
      color: colors.muted,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 20,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    rowPressed: { backgroundColor: colors.pressed },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
    checkmark: { color: colors.onPrimary, fontWeight: '700' },
    thumb: { width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: 6 },
    thumbEmpty: { backgroundColor: colors.pressed },
    rowTitle: { flex: 1, fontSize: 16 },
    rowRight: { alignItems: 'flex-end', gap: 2 },
    rowCount: { color: colors.muted, fontVariant: ['tabular-nums'] },
    statusPending: { color: colors.primary, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
    statusDone: { color: colors.muted, fontSize: 12 },
    notice: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
    noticeText: { fontSize: 16, lineHeight: 24 },
    primaryButton: { backgroundColor: colors.primary, paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
    primaryButtonText: { color: colors.onPrimary, fontSize: 16, fontWeight: '600' },
    banner: { backgroundColor: colors.warningBg, borderRadius: 8, padding: 12, gap: 6 },
    bannerText: { lineHeight: 20 },
    bannerAction: { color: colors.primary, fontWeight: '600' },
  });
