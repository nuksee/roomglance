import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { color, GUTTER, TOUCH } from './theme';

export type IconName = React.ComponentProps<typeof MaterialIcons>['name'];

export function Icon({ name, size = 24, tint = color.text }: { name: IconName; size?: number; tint?: string }) {
  return <MaterialIcons name={name} size={size} color={tint} />;
}

/** Icon-only button; `label` is what a screen reader says. */
export function IconButton({
  icon,
  label,
  onPress,
  size = TOUCH,
  iconSize = 24,
  filled = false,
  on = false,
  style,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  size?: number;
  iconSize?: number;
  filled?: boolean;
  on?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={Math.max(0, (TOUCH - size) / 2)}
      style={({ pressed }) => [
        styles.center,
        { width: size, height: size, borderRadius: size / 2 },
        filled && styles.filled,
        on && styles.on,
        pressed && styles.pressed,
        style,
      ]}
    >
      <Icon name={icon} size={iconSize} tint={on ? color.onAccent : color.text} />
    </Pressable>
  );
}

/** Text button, optionally with an icon. */
export function Button({
  title,
  icon,
  onPress,
  primary = false,
  style,
}: {
  title: string;
  icon?: IconName;
  onPress: () => void;
  primary?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const tint = primary ? color.onAccent : color.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, primary && styles.on, pressed && styles.pressed, style]}
    >
      {icon ? <Icon name={icon} size={20} tint={tint} /> : null}
      <Text style={[styles.buttonText, { color: tint }]}>{title}</Text>
    </Pressable>
  );
}

/** Screen header: back, title, and whatever goes on the right. */
export function TopBar({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.topBar}>
      <IconButton icon="arrow-back" label="Back" onPress={onBack} />
      <Text style={styles.topTitle} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Something went wrong, in words, with a way forward. */
export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.error} accessibilityLiveRegion="polite">
      <Icon name="error-outline" size={20} tint={color.danger} />
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? <Button title="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: color.raised },
  on: { backgroundColor: color.accent },
  pressed: { opacity: 0.6 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: TOUCH,
    paddingHorizontal: 18,
    borderRadius: TOUCH / 2,
    backgroundColor: color.raised,
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 56,
    paddingLeft: 4,
    paddingRight: GUTTER,
  },
  topTitle: { flex: 1, color: color.text, fontSize: 20, fontWeight: '700' },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: color.surface,
  },
  errorText: { flex: 1, color: color.danger, fontSize: 14, lineHeight: 20 },
});
