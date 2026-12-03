import * as Application from 'expo-application';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  type SignedInUser,
  getAccessToken,
  hasDriveScope,
  restoreSignIn,
  signIn,
  signOut,
} from './src/auth/googleAuth';
import { DRIVE_ROOT_FOLDER_NAME } from './src/config';
import { DriveApiError, createDriveClient } from './src/drive/driveClient';

// 第二階段：Google 登入與 Drive 連線測試畫面，開始做相簿功能時換掉。
// 每一步結果都印 [spike] 到 Metro 記錄，讓開發機的終端機也看得到。

function errorText(error: unknown): string {
  if (error instanceof DriveApiError) return `${error.message}：${error.body.slice(0, 300)}`;
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<readonly string[]>([]);
  const drive = useMemo(() => createDriveClient(getAccessToken), []);

  const log = (line: string) => {
    console.log(`[spike] ${line}`);
    setLogs((prev) => [...prev, line]);
  };

  useEffect(() => {
    log(`applicationId=${Application.applicationId ?? '?'}`);
    restoreSignIn().then((restored) => {
      setUser(restored);
      log(restored ? `已恢復登入：${restored.email}` : '尚未登入');
    });
  }, []);

  const run = async (label: string, task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch (error) {
      log(`${label} 失敗：${errorText(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const onSignIn = () =>
    run('登入', async () => {
      const result = await signIn();
      if (result.kind === 'signedIn') {
        setUser(result.user);
        log(`登入成功：${result.user.email}，drive.file 權限：${hasDriveScope(result.user) ? '有' : '沒有'}`);
      } else if (result.kind === 'cancelled') {
        log('使用者取消登入');
      } else {
        log(`登入失敗：${result.message}`);
      }
    });

  const onDriveTest = () =>
    run('Drive 測試', async () => {
      const root = await drive.ensureFolder(DRIVE_ROOT_FOLDER_NAME);
      log(`根資料夾「${root.name}」id=${root.id}`);
      const testFolder = await drive.ensureFolder('連線測試', root.id);
      log(`子資料夾「${testFolder.name}」id=${testFolder.id}`);
      const children = await drive.listChildFolders(root.id);
      log(`根資料夾底下共 ${children.length} 個資料夾：${children.map((f) => f.name).join('、')}`);
    });

  const onSignOut = () =>
    run('登出', async () => {
      await signOut();
      setUser(null);
      log('已登出');
    });

  return (
    <View style={styles.container}>
      <Text style={styles.title}>相簿備份</Text>
      <Text style={styles.subtitle}>Google 登入與 Drive 連線測試</Text>
      <Text style={styles.status}>{user ? `已登入：${user.email}` : '尚未登入'}</Text>

      <View style={styles.buttons}>
        {user ? (
          <>
            <Button label="測試 Drive（建立資料夾）" onPress={onDriveTest} disabled={busy} />
            <Button label="登出" onPress={onSignOut} disabled={busy} />
          </>
        ) : (
          <Button label="用 Google 登入" onPress={onSignIn} disabled={busy} />
        )}
      </View>

      <ScrollView style={styles.logBox} contentContainerStyle={styles.logContent}>
        {logs.map((line, index) => (
          <Text key={index} selectable style={styles.logLine}>
            {line}
          </Text>
        ))}
      </ScrollView>
      <StatusBar style="auto" />
    </View>
  );
}

function Button({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, (pressed || disabled) && styles.buttonDim]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', paddingTop: 80, paddingHorizontal: 20, gap: 8 },
  title: { fontSize: 24, fontWeight: '600' },
  subtitle: { color: '#666' },
  status: { marginTop: 8, fontSize: 16 },
  buttons: { gap: 12, marginVertical: 16 },
  button: { backgroundColor: '#1a73e8', paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
  buttonDim: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  logBox: { flex: 1, backgroundColor: '#f6f8fa', borderRadius: 8, marginBottom: 40 },
  logContent: { padding: 12, gap: 6 },
  logLine: { fontFamily: 'Menlo', fontSize: 12 },
});
