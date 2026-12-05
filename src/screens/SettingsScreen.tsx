import { Modal, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import type { GoogleAccount } from '../auth/useGoogleAccount';
import { UPLOAD_BATCH_SIZE } from '../backup/useBackup';
import { DAILY_REQUEST_LIMIT, estimateRemainingPhotos } from '../quota/apiUsage';
import { Text } from './ThemedText';
import { type Appearance, type Colors, useThemedStyles } from './theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  account: GoogleAccount;
  /** 備份中：不能登出、不能改設定 */
  locked: boolean;
  includeVideos: boolean;
  onIncludeVideosChange: (value: boolean) => void;
  /** 今天（太平洋時間）本機送出的 API 請求數 */
  usedToday: number;
  appearance: Appearance;
  onAppearanceChange: (value: Appearance) => void;
};

const APPEARANCE_OPTIONS: readonly { value: Appearance; label: string }[] = [
  { value: 'system', label: '跟隨系統' },
  { value: 'light', label: '淺色' },
  { value: 'dark', label: '深色' },
];

/** 設定頁：Google 帳號、備份選項、今天的 API 用量。 */
export function SettingsScreen({
  visible,
  onClose,
  account,
  locked,
  includeVideos,
  onIncludeVideosChange,
  usedToday,
  appearance,
  onAppearanceChange,
}: Props) {
  const styles = useThemedStyles(createStyles);
  const { user, busy } = account;
  const remaining = estimateRemainingPhotos(usedToday, UPLOAD_BATCH_SIZE);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>設定</Text>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={styles.action}>完成</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <Section title="Google 帳號">
            <View style={styles.row}>
              <Text style={styles.rowText} numberOfLines={1}>
                {busy ? '…' : user ? user.email : '尚未登入'}
              </Text>
              {!busy && !locked && (
                <Pressable onPress={user ? account.signOut : account.signIn} hitSlop={8}>
                  <Text style={styles.action}>{user ? '登出' : '登入'}</Text>
                </Pressable>
              )}
            </View>
            {account.message && <Text style={styles.error}>{account.message}</Text>}
            {locked && <Text style={styles.muted}>備份中不能切換帳號。</Text>}
          </Section>

          <Section title="備份">
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text>包含影片</Text>
                <Text style={styles.muted}>Live Photo 的短片一律備份（在 Google 相簿是另一個項目）。</Text>
              </View>
              <Switch value={includeVideos} onValueChange={onIncludeVideosChange} disabled={locked} />
            </View>
            {locked && <Text style={styles.muted}>下次開始備份時套用。</Text>}
          </Section>

          <Section title="今天的 Google 相簿用量">
            <Text>
              約 {usedToday.toLocaleString()} / {DAILY_REQUEST_LIMIT.toLocaleString()} 次請求
            </Text>
            <Text style={styles.muted}>
              約可再傳 {remaining.toLocaleString()} 個項目。這是本機估算，太平洋時間午夜重置。
            </Text>
          </Section>

          <Section title="外觀">
            <View style={styles.segments}>
              {APPEARANCE_OPTIONS.map((option) => {
                const active = option.value === appearance;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => onAppearanceChange(option.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    style={[styles.segment, active && styles.segmentActive]}
                  >
                    <Text style={active ? styles.segmentTextActive : undefined}>{option.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

const createStyles = (colors: Colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: 12,
    },
    title: { fontSize: 22, fontWeight: '700' },
    content: { paddingHorizontal: 20, paddingBottom: 40, gap: 20 },
    section: { gap: 6 },
    sectionTitle: { color: colors.muted, fontSize: 13, fontWeight: '600' },
    card: { gap: 8, padding: 14, borderRadius: 10, backgroundColor: colors.pressed },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    rowText: { flex: 1, gap: 2 },
    muted: { color: colors.muted, fontSize: 13 },
    error: { color: colors.danger, fontSize: 13 },
    action: { color: colors.primary, fontWeight: '600', fontSize: 16 },
    segments: { flexDirection: 'row', gap: 8 },
    segment: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    segmentActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    segmentTextActive: { color: colors.onPrimary, fontWeight: '600' },
  });
