import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAlbumSelection } from './src/albums/useAlbumSelection';
import { useGoogleAccount } from './src/auth/useGoogleAccount';
import { useBackup } from './src/backup/useBackup';
import { useApiUsage } from './src/quota/useApiUsage';
import { AccountBar } from './src/screens/AccountBar';
import { AlbumListScreen } from './src/screens/AlbumListScreen';
import { BackupPanel } from './src/screens/BackupPanel';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { colors } from './src/screens/theme';
import { useIncludeVideos } from './src/settings/useIncludeVideos';

export default function App() {
  const account = useGoogleAccount();
  const albums = useAlbumSelection();
  const usage = useApiUsage();
  const backup = useBackup(usage.record);
  const videos = useIncludeVideos();
  const running = backup.state.kind === 'running';
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>相簿備份</Text>
        <Pressable onPress={() => setSettingsOpen(true)} hitSlop={12} accessibilityRole="button">
          <Text style={styles.headerAction}>設定</Text>
        </Pressable>
      </View>
      <AccountBar account={account} disabled={running} />
      <View style={styles.body}>
        <AlbumListScreen state={albums} locked={running} />
      </View>
      {(albums.access === 'full' || albums.access === 'limited') && (
        <BackupPanel
          backup={backup}
          selectedAlbums={albums.selectedAlbums}
          signedIn={account.user !== null}
          photosAccess={!account.needsPhotosAccess}
          includeVideos={videos.includeVideos}
        />
      )}
      <SettingsScreen
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        account={account}
        locked={running}
        includeVideos={videos.includeVideos}
        onIncludeVideosChange={videos.setIncludeVideos}
        usedToday={usage.usedToday}
      />
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, paddingTop: 64, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  title: { fontSize: 28, fontWeight: '700' },
  headerAction: { color: colors.primary, fontSize: 17, fontWeight: '600' },
  body: { flex: 1 },
});
