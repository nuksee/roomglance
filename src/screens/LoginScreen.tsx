import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { login, verifyTwoFactor } from '../api/blink';
import { ErrorNote, Icon, IconButton } from '../ui/controls';
import { color } from '../ui/theme';

export default function LoginScreen({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const passwordRef = useRef<TextInput>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = needsCode ? code.trim().length > 0 : email.trim().length > 0 && password.length > 0;

  async function submit() {
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    try {
      if (needsCode) {
        await verifyTwoFactor(code.trim());
        onDone();
      } else {
        const result = await login(email.trim(), password);
        setPassword(''); // never keep it around
        if (result === '2fa') setNeedsCode(true);
        else onDone();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Icon name="videocam" size={44} tint={color.accent} />
      <View style={styles.intro}>
        <Text style={styles.title} accessibilityRole="header">
          {needsCode ? 'Enter your code' : Constants.expoConfig?.name}
        </Text>
        <Text style={styles.subtitle}>
          {needsCode
            ? `Blink sent a verification code for ${email.trim()}.`
            : 'Sign in with your Blink account. Your password is not stored. This app is not made by Blink or Amazon.'}
        </Text>
      </View>

      {!needsCode ? (
        <>
          <View style={styles.field}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              accessibilityLabel="Email"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => passwordRef.current?.focus()}
              value={email}
              onChangeText={setEmail}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <View>
              <TextInput
                ref={passwordRef}
                style={[styles.input, styles.passwordInput]}
                accessibilityLabel="Password"
                autoCapitalize="none"
                autoComplete="password"
                autoCorrect={false}
                secureTextEntry={!showPassword}
                returnKeyType="go"
                onSubmitEditing={submit}
                value={password}
                onChangeText={setPassword}
              />
              <IconButton
                icon={showPassword ? 'visibility-off' : 'visibility'}
                label={showPassword ? 'Hide password' : 'Show password'}
                onPress={() => setShowPassword((v) => !v)}
                style={styles.eye}
              />
            </View>
          </View>
        </>
      ) : (
        <View style={styles.field}>
          <Text style={styles.label}>Verification code</Text>
          <TextInput
            style={[styles.input, styles.codeInput]}
            accessibilityLabel="Verification code"
            autoComplete="sms-otp"
            autoFocus
            keyboardType="number-pad"
            returnKeyType="go"
            onSubmitEditing={submit}
            value={code}
            onChangeText={setCode}
          />
        </View>
      )}

      {error ? <ErrorNote message={error} /> : null}

      <Pressable
        style={({ pressed }) => [styles.button, !ready && styles.disabled, pressed && styles.pressed]}
        onPress={submit}
        disabled={busy || !ready}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || !ready, busy }}
      >
        {busy ? (
          <ActivityIndicator color={color.onAccent} />
        ) : (
          <Text style={styles.buttonText}>{needsCode ? 'Verify code' : 'Sign in'}</Text>
        )}
      </Pressable>
      {needsCode ? (
        <Pressable
          style={styles.link}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => {
            setNeedsCode(false);
            setCode('');
            setError(null);
          }}
        >
          <Text style={styles.linkText}>Back to sign in</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, gap: 20 },
  intro: { gap: 6 },
  title: { color: color.text, fontSize: 30, fontWeight: '700' },
  subtitle: { color: color.muted, fontSize: 15, lineHeight: 22 },
  field: { gap: 8 },
  label: { color: color.text, fontSize: 14, fontWeight: '700' },
  input: {
    backgroundColor: color.surface,
    color: color.text,
    borderWidth: 1,
    borderColor: '#6b717b',
    borderRadius: 14,
    paddingHorizontal: 16,
    minHeight: 54,
    fontSize: 16,
  },
  passwordInput: { paddingRight: 56 },
  eye: { position: 'absolute', right: 4, top: 3 },
  codeInput: { fontSize: 24, letterSpacing: 6 },
  button: {
    backgroundColor: color.accent,
    borderRadius: 27,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: color.onAccent, fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: color.accent, fontSize: 15, fontWeight: '700' },
});
