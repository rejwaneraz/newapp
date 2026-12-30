import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../app-context';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function Btn({ title, onPress, icon, kind = 'plain', disabled }: { title: string; onPress: () => void; icon?: IconName; kind?: 'plain' | 'primary' | 'danger'; disabled?: boolean }) {
  const { c } = useApp();
  const color = kind === 'primary' ? '#fff' : kind === 'danger' ? c.danger : c.text;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: kind === 'primary' ? c.accent : c.card, borderColor: c.line, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      {icon && <Ionicons name={icon} size={16} color={color} />}
      <Text style={{ color, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

export function IconBtn({ name, onPress, color, size = 22, label }: { name: IconName; onPress: () => void; color?: string; size?: number; label: string }) {
  const { c } = useApp();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={{ padding: 6 }}>
      <Ionicons name={name} size={size} color={color ?? c.text} />
    </Pressable>
  );
}

export function Chip({ title, on, onPress }: { title: string; on: boolean; onPress: () => void }) {
  const { c } = useApp();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[s.chip, { backgroundColor: on ? c.accent : c.card, borderColor: on ? c.accent : c.line }]}>
      <Text style={{ color: on ? '#fff' : c.text, fontSize: 13 }}>{title}</Text>
    </Pressable>
  );
}

export const Chips = ({ children }: { children: React.ReactNode }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}>{children}</ScrollView>
);

export function Empty({ icon, title, text, children }: { icon: IconName; title: string; text: string; children?: React.ReactNode }) {
  const { c } = useApp();
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={48} color={c.dim} />
      <Text style={{ color: c.text, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>{title}</Text>
      <Text style={{ color: c.dim, textAlign: 'center', lineHeight: 20 }}>{text}</Text>
      {children}
    </View>
  );
}

export const Loading = ({ text }: { text?: string }) => {
  const { c } = useApp();
  return <View style={s.empty}><ActivityIndicator color={c.accent} size="large" />{text ? <Text style={{ color: c.dim }}>{text}</Text> : null}</View>;
};

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const { c } = useApp();
  const inset = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" style={s.shade} onPress={onClose} />
      <View style={[s.sheet, { backgroundColor: c.bg, borderColor: c.line, paddingBottom: inset.bottom + 16 }]}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: '700' }}>{title}</Text>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

export type Ask = { title: string; suggestions?: string[]; run: (value: string) => void } | null;
export function Prompt({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const { c } = useApp();
  const [value, setValue] = useState('');
  const submit = (v: string) => { if (v.trim()) ask?.run(v.trim()); setValue(''); onClose(); };
  return (
    <Sheet visible={!!ask} onClose={() => { setValue(''); onClose(); }} title={ask?.title ?? ''}>
      <TextInput value={value} onChangeText={setValue} autoFocus placeholder="Name" placeholderTextColor={c.dim} onSubmitEditing={() => submit(value)}
        style={{ color: c.text, borderColor: c.line, borderWidth: 1, borderRadius: 10, padding: 10 }} />
      {!!ask?.suggestions?.length && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{ask.suggestions.map((n) => <Chip key={n} title={n} on={false} onPress={() => submit(n)} />)}</View>}
      <Btn title="Save" kind="primary" onPress={() => submit(value)} />
    </Sheet>
  );
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode; onError: (m: string) => void }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) { return { error: e.message }; }
  componentDidCatch(e: Error) { this.props.onError(e.stack ?? e.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={[s.empty, { backgroundColor: '#0b0b10' }]}>
        <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700' }}>The screen crashed</Text>
        <Text style={{ color: '#aaa', textAlign: 'center' }}>{this.state.error}</Text>
        <Pressable onPress={() => this.setState({ error: null })}><Text style={{ color: '#ff3b6b', fontWeight: '700' }}>Try again</Text></Pressable>
      </View>
    );
  }
}

const s = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '75%', padding: 16, gap: 12, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 1 },
});
