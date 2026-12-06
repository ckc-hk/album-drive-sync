import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { useAlbumSelection } from './src/albums/useAlbumSelection';
import { useGoogleAccount } from './src/auth/useGoogleAccount';
import { useBackedUpCounts } from './src/backup/useBackedUpCounts';
import { useBackup } from './src/backup/useBackup';
import { useApiUsage } from './src/quota/useApiUsage';
import { AccountBar } from './src/screens/AccountBar';
import { AlbumListScreen } from './src/screens/AlbumListScreen';
import { BackupPanel } from './src/screens/BackupPanel';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { type Colors, colorsFor, resolveScheme, ThemeContext } from './src/screens/theme';
import { useAppearance } from './src/settings/useAppearance';
import { useIncludeVideos } from './src/settings/useIncludeVideos';

export default function App() {
  const account = useGoogleAccount();
  const albums = useAlbumSelection();
  const usage = useApiUsage();
  const backup = useBackup(usage.record);
  const videos = useIncludeVideos();
  const running = backup.state.kind === 'running';
  // 備份狀態改變（例如結束）或相簿重新整理時重讀已備份數
  const backedUpCounts = useBackedUpCounts(`${backup.state.kind}-${albums.coverVersion}`);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { appearance, setAppearance } = useAppearance();
  const scheme = resolveScheme(appearance, useColorScheme());
  const colors = colorsFor(scheme);
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ThemeContext.Provider value={colors}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>相簿備份</Text>
          <Pressable onPress={() => setSettingsOpen(true)} hitSlop={12} accessibilityRole="button">
            <Text style={styles.headerAction}>設定</Text>
          </Pressable>
        </View>
        <AccountBar account={account} disabled={running} />
        <View style={styles.body}>
          <AlbumListScreen state={albums} locked={running} backedUpCounts={backedUpCounts} />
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
          appearance={appearance}
          onAppearanceChange={setAppearance}
        />
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      </View>
    </ThemeContext.Provider>
  );
}

const createStyles = (colors: Colors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background, paddingTop: 64, gap: 8 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
    title: { fontSize: 28, fontWeight: '700', color: colors.text },
    headerAction: { color: colors.primary, fontSize: 17, fontWeight: '600' },
    body: { flex: 1 },
  });
