import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

import { AccountBar } from './src/screens/AccountBar';
import { AlbumListScreen } from './src/screens/AlbumListScreen';
import { colors } from './src/screens/theme';

export default function App() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>相簿備份</Text>
      <AccountBar />
      <View style={styles.body}>
        <AlbumListScreen />
      </View>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, paddingTop: 64, gap: 8 },
  title: { fontSize: 28, fontWeight: '700', paddingHorizontal: 20 },
  body: { flex: 1 },
});
