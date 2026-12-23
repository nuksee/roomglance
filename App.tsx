import React, { useEffect, useState } from 'react';
import { ActivityIndicator, I18nManager, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { loadSession, type Session } from './src/api/blink';
import HomeScreen from './src/screens/HomeScreen';
import LoginScreen from './src/screens/LoginScreen';
import { color } from './src/ui/theme';

// English UI: left-to-right. Earlier builds forced RTL, and Android keeps that
// flag across updates, so turn it off explicitly (takes effect on next launch).
I18nManager.allowRTL(false);
I18nManager.forceRTL(false);

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  async function reload() {
    setSession(await loadSession());
    setReady(true);
  }

  useEffect(() => {
    void reload();
  }, []);

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics} style={styles.container}>
      <StatusBar style="light" />
      {!ready ? (
        <ActivityIndicator color={color.text} style={styles.spinner} />
      ) : session ? (
        <HomeScreen initialSession={session} onLogout={() => setSession(null)} />
      ) : (
        <LoginScreen onDone={reload} />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: color.bg },
  spinner: { flex: 1 },
});
