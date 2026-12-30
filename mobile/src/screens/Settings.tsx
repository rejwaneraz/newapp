import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useIsFocused } from '@react-navigation/native';
import appJson from '../../app.json';
import { Grab } from '../native';
import { report, useApp } from '../app-context';
import { bytes } from '../format';
import { Btn, Chip, Sheet } from '../components/ui';

async function pickText() {
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  return r.canceled ? null : Grab.readText(r.assets[0].uri);
}

export function Settings({ route, navigation }: any) {
  const app = useApp();
  const { c, settings, setSetting } = app;
  const focused = useIsFocused();
  const [session, setSession] = useState({ tiktok: false, instagram: false });
  const [stats, setStats] = useState<Awaited<ReturnType<typeof Grab.storageStats>> | null>(null);
  const [busy, setBusy] = useState('');
  const [logs, setLogs] = useState<{ ts: number; level: string; message: string }[] | null>(null);

  const refresh = useCallback(() => {
    Grab.sessionStatus().then(setSession).catch(report);
    Grab.storageStats().then(setStats).catch(report);
  }, []);
  useEffect(() => { if (focused) refresh(); }, [focused, app.version]);
  useEffect(() => { const sub = Grab.addListener('onProgress', (e) => { if (e.task === 'scan') setBusy(`Scanning ${e.done}/${e.total} files…`); }); return () => sub.remove(); }, []);

  const task = async (label: string, run: () => Promise<void>) => {
    setBusy(label);
    try { await run(); } catch (e) { report(e); }
    setBusy(''); app.bump(); refresh();
  };
  const importLibrary = () => Alert.alert('Import old library',
    'In the next screen open Download → TikTokGrab and tap “Use this folder”. Choosing TikTokGrab (not only “library”) also lets the app read Backup/meta/tiktokgrab.json.\n\nFiles are only read. Nothing is moved, renamed or deleted. Running it again is safe.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Choose folder', onPress: () => task('Waiting for folder…', async () => {
      const tree = await Grab.pickFolder();
      if (!tree) return;
      setBusy('Scanning…');
      const r = await Grab.scanLibrary(tree);
      Alert.alert('Import finished', `${r.found} media file(s) found\n${r.imported} newly imported\n${r.skipped} already in library\n${r.unreadable} unreadable (left untouched)\n${r.notMedia} non-media file(s) ignored\nMetadata: ${r.metaMatched} file(s) matched, ${r.metaRecords} record(s) read${r.metaError ? `\n\n${r.metaError}` : ''}`);
    }) }]);
  useEffect(() => { if (route.params?.importNow) { navigation.setParams({ importNow: undefined }); importLibrary(); } }, [route.params?.importNow]);

  const restore = () => task('Restoring…', async () => {
    const text = await pickText();
    if (!text) return;
    const info = await Grab.inspectBackup(text);
    await new Promise<void>((resolve, reject) => Alert.alert('Restore this backup?',
      `Created ${new Date(info.createdAt).toLocaleString()}\n${info.media} media records, ${info.creators} creators, ${info.downloads} history entries.\n\nRestore merges with your current data; nothing is deleted.`,
      [{ text: 'Cancel', onPress: () => resolve() }, { text: 'Restore', onPress: () => Grab.restoreBackup(text).then((r) => { Alert.alert('Restored', `${r.added} added, ${r.merged} merged, ${r.unavailable} skipped because their files are not accessible (import the media folder first, then restore again).`); resolve(); }, reject) }],
      { onDismiss: () => resolve() }));
  });
  const signOut = (name: string, domain: 'tiktok.com' | 'instagram.com') => Alert.alert(`Sign out of ${name}?`, 'The session cookies are erased from this app.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => Grab.signOut(domain).then(refresh).catch(report) }]);

  const Section = ({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) => (
    <View style={{ backgroundColor: c.card, borderRadius: 14, padding: 14, gap: 10 }}>
      <Text style={{ color: c.text, fontWeight: '700', fontSize: 16 }}>{title}</Text>
      {note ? <Text style={{ color: c.dim, fontSize: 12, lineHeight: 17 }}>{note}</Text> : null}
      {children}
    </View>
  );
  const row = { flexDirection: 'row' as const, gap: 8, flexWrap: 'wrap' as const, alignItems: 'center' as const };
  const label = { color: c.text, flex: 1 };

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: 12, gap: 12 }}>
      {!!busy && <Text style={{ color: c.accent, fontWeight: '600' }}>{busy}</Text>}
      <Section title="Accounts" note="Sign in on the official website inside the app. Cookies stay in this app's private storage and are never included in logs or backups. Signing in does not grant access to content your account cannot see. Google/Apple sign-in may be blocked inside apps.">
        {([['TikTok', 'tiktok', 'tiktok.com', 'https://www.tiktok.com/login'], ['Instagram', 'instagram', 'instagram.com', 'https://www.instagram.com/accounts/login/']] as const).map(([name, key, domain, url]) => (
          <View key={key} style={row}>
            <Text style={label}>{name}: <Text style={{ color: session[key] ? c.ok : c.dim }}>{session[key] ? 'session cookie present' : 'not signed in'}</Text></Text>
            {session[key] ? <Btn title="Sign out" onPress={() => signOut(name, domain)} /> : <Btn title="Sign in" onPress={() => navigation.navigate('Browser', { url })} />}
          </View>
        ))}
        <Btn title="Import cookies.txt" icon="key-outline" onPress={() => task('Importing cookies…', async () => { const t = await pickText(); if (t) Alert.alert('Cookies', `${await Grab.importCookies(t)} TikTok/Instagram cookie(s) imported.`); })} />
      </Section>

      <Section title="Library & storage" note="New downloads are saved to Download/TikTokGrabV2/library/. Imported files stay where they are.">
        {stats && <Text style={{ color: c.text, lineHeight: 20 }}>{stats.files} files · {bytes(stats.library)} in library{'\n'}{bytes(stats.free)} free of {bytes(stats.total)}{'\n'}Cache {bytes(stats.cache)} · partial downloads {bytes(stats.partial)}</Text>}
        <Btn title="Import old TikTokGrab library" icon="folder-open-outline" kind="primary" disabled={!!busy} onPress={importLibrary} />
        <Btn title="Check files are accessible" onPress={() => task('Checking files…', async () => { const n = await Grab.verifyLibrary(); Alert.alert('Check finished', n ? `${n} file(s) cannot be opened and are marked “Missing”.` : 'All library files are accessible.'); })} />
        <Btn title="Clear thumbnail cache" onPress={() => task('Clearing…', () => Grab.clearCache())} />
      </Section>

      <Section title="Backup" note="Backs up tags, collections, likes, saved items, creators, history and settings. Media files are not included.">
        <Btn title="Create backup" icon="save-outline" onPress={() => task('Backing up…', async () => Alert.alert('Backup created', await Grab.backup()))} />
        <Btn title="Restore from backup" icon="refresh-outline" onPress={restore} />
      </Section>

      <Section title="Downloads" note="Quality applies to newly fetched links. “H.264” is the most compatible; “Highest” may use H.265 if this phone can decode it.">
        <View style={row}>{(['highest', 'h264', 'smallest'] as const).map((q) => <Chip key={q} title={{ highest: 'Highest', h264: 'H.264', smallest: 'Data saver' }[q]} on={settings.quality === q} onPress={() => setSetting('quality', q)} />)}</View>
        <Text style={{ color: c.dim }}>HEVC decoder: {app.hevc ? 'available' : 'not available'}</Text>
        <View style={row}><Text style={label}>Parallel downloads</Text>{[1, 2, 3, 4].map((n) => <Chip key={n} title={String(n)} on={settings.concurrency === n} onPress={() => setSetting('concurrency', n)} />)}</View>
        <View style={row}><Text style={label}>Automatic retries</Text>{[0, 3, 5].map((n) => <Chip key={n} title={String(n)} on={settings.retries === n} onPress={() => setSetting('retries', n)} />)}</View>
        <View style={row}><Text style={label}>Skip already downloaded</Text><Switch value={settings.skipDuplicates} onValueChange={(v) => setSetting('skipDuplicates', v)} /></View>
        <View style={row}><Text style={label}>Completion notification</Text><Switch value={settings.notifications} onValueChange={(v) => setSetting('notifications', v)} /></View>
        <Text style={{ color: c.dim, fontSize: 12 }}>Android always shows a notification while downloads are running.</Text>
      </Section>

      <Section title="Appearance">
        <View style={row}><Text style={label}>Theme</Text>{(['system', 'light', 'dark'] as const).map((t) => <Chip key={t} title={t} on={settings.theme === t} onPress={() => setSetting('theme', t)} />)}</View>
        <View style={row}><Text style={label}>Grid columns</Text>{[2, 3, 4].map((n) => <Chip key={n} title={String(n)} on={settings.grid === n} onPress={() => setSetting('grid', n)} />)}</View>
      </Section>

      <Section title="Advanced">
        <Text style={{ color: c.dim, lineHeight: 19 }}>Version {appJson.expo.version} ({appJson.expo.android.versionCode}) · {appJson.expo.android.package}{'\n'}Database schema v{stats?.schema} · {bytes(stats?.database ?? 0)}{'\n'}
          {stats?.lastMigration ? `Last import: ${stats.lastMigration.status}, ${stats.lastMigration.imported} imported` : 'No library import yet'}{'\n'}Download timings are shown in the Add → Queue list.</Text>
        <Btn title="Logs & crash reports" icon="document-text-outline" onPress={() => Grab.listLogs().then(setLogs).catch(report)} />
      </Section>

      <Sheet visible={!!logs} title="Logs" onClose={() => setLogs(null)}>
        <Btn title="Clear logs" onPress={() => Grab.clearLogs().then(() => setLogs([])).catch(report)} />
        {!logs?.length && <Text style={{ color: c.dim }}>No errors recorded.</Text>}
        {logs?.map((l, i) => <Text key={i} selectable style={{ color: l.level === 'info' ? c.text : c.danger, fontSize: 11 }}>{new Date(l.ts).toLocaleString()} [{l.level}] {l.message}</Text>)}
      </Sheet>
    </ScrollView>
  );
}
