import * as Application from 'expo-application';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

// 第一階段：只驗證建置流程。顯示實際安裝後的 bundle ID，確認 SideStore 是否改寫。
const EXPECTED_BUNDLE_ID = 'com.ckc.albumdrivesync';

export default function App() {
  const actualId = Application.applicationId ?? '（讀不到）';
  const matches = actualId === EXPECTED_BUNDLE_ID;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>相簿備份</Text>
      <Text>建置流程驗證版</Text>
      <Text style={styles.label}>實際 bundle ID</Text>
      <Text selectable style={styles.value}>
        {actualId}
      </Text>
      <Text style={matches ? styles.ok : styles.warn}>
        {matches ? '與 app.json 相同' : `與 app.json（${EXPECTED_BUNDLE_ID}）不同`}
      </Text>
      <Text style={styles.label}>
        版本 {Application.nativeApplicationVersion ?? '?'}（{Application.nativeBuildVersion ?? '?'}）
      </Text>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  title: { fontSize: 24, fontWeight: '600' },
  label: { marginTop: 16, color: '#666' },
  value: { fontSize: 16, fontFamily: 'Menlo' },
  ok: { color: '#1a7f37' },
  warn: { color: '#cf222e' },
});
