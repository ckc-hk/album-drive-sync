import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import type { GoogleAccount } from '../auth/useGoogleAccount';
import { UPLOAD_BATCH_SIZE } from '../backup/useBackup';
import { DAILY_REQUEST_LIMIT, estimateRemainingPhotos } from '../quota/apiUsage';
import { colors } from './theme';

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
};

/** 設定頁：Google 帳號、備份選項、今天的 API 用量。 */
export function SettingsScreen({
  visible,
  onClose,
  account,
  locked,
  includeVideos,
  onIncludeVideosChange,
  usedToday,
}: Props) {
  const { user, busy } = account;
  const remaining = estimateRemainingPhotos(usedToday, UPLOAD_BATCH_SIZE);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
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
      </ScrollView>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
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
});
