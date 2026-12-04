import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

import { useAlbumSelection } from './src/albums/useAlbumSelection';
import { useGoogleAccount } from './src/auth/useGoogleAccount';
import { useBackup } from './src/backup/useBackup';
import { AccountBar } from './src/screens/AccountBar';
import { AlbumListScreen } from './src/screens/AlbumListScreen';
import { BackupPanel } from './src/screens/BackupPanel';
import { colors } from './src/screens/theme';

export default function App() {
  const account = useGoogleAccount();
  const albums = useAlbumSelection();
  const backup = useBackup();
  const running = backup.state.kind === 'running';

  return (
    <View style={styles.container}>
      <Text style={styles.title}>相簿備份</Text>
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
        />
      )}
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, paddingTop: 64, gap: 8 },
  title: { fontSize: 28, fontWeight: '700', paddingHorizontal: 20 },
  body: { flex: 1 },
});
