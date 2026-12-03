import * as Application from 'expo-application';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

// 第一次安裝用的驗證畫面（由 /new-project 產生），開始寫功能時換掉。
// Sideloadly 簽名會在 app.json 的 bundle ID 後面加上 Apple Team ID，
// 外部設定（Google OAuth 等）要填的是實際安裝後的值。
const CONFIGURED_BUNDLE_ID = 'com.ckc.albumdrivesync';
const EXPECTED_INSTALLED_BUNDLE_ID = 'com.ckc.albumdrivesync.GH37Z2693H';

export default function App() {
  const actualId = Application.applicationId ?? '（讀不到）';
  const matches = actualId === EXPECTED_INSTALLED_BUNDLE_ID;
  // 印到 Metro 記錄，讓開發機上的終端機也看得到結果
  console.log(`[bundle-check] applicationId=${actualId} expected=${EXPECTED_INSTALLED_BUNDLE_ID} matches=${matches}`);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>相簿備份</Text>
      <Text>安裝驗證版</Text>
      <Text style={styles.label}>實際 bundle ID</Text>
      <Text selectable style={styles.value}>
        {actualId}
      </Text>
      <Text style={matches ? styles.ok : styles.warn}>
        {matches
          ? '與預期相同，外部設定請填這個值'
          : `與預期（${EXPECTED_INSTALLED_BUNDLE_ID}）不同，請更新 CLAUDE.md 的 Bundle ID 段落`}
      </Text>
      <Text style={styles.label}>app.json：{CONFIGURED_BUNDLE_ID}</Text>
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
  ok: { color: '#1a7f37', textAlign: 'center' },
  warn: { color: '#cf222e', textAlign: 'center' },
});
