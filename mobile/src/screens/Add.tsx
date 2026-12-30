import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { Download, Grab } from '../native';
import { report, useApp } from '../app-context';
import { DESKTOP_UA } from '../extract/inject';
import { Item, parseTarget } from '../extract/parse';
import { bytes, clock, eta } from '../format';
import { Btn, Chip, Chips, Empty, IconBtn } from '../components/ui';
import { Resolver } from '../components/Resolver';

type Job = { item: Item; download: boolean; only?: number };

export function Add({ navigation }: any) {
  const app = useApp();
  const { c, results, addResults, clearResults } = app;
  const { width } = useWindowDimensions();
  const [input, setInput] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [known, setKnown] = useState<Set<string>>(new Set());
  const [grid, setGrid] = useState(true);
  const [sort, setSort] = useState<'found' | 'latest' | 'popular'>('found');
  const [tab, setTab] = useState<'media' | 'queue'>('media');
  const [queue, setQueue] = useState<Download[]>([]);
  const [fetching, setFetching] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const failures = useRef<string[]>([]);
  const completed = useRef(-1);
  const focused = useIsFocused();

  const refresh = useCallback(async () => {
    try {
      const rows = await Grab.listDownloads();
      setQueue(rows);
      const done = rows.filter((r) => r.status === 'completed').length;
      if (completed.current >= 0 && done !== completed.current) app.bump();
      completed.current = done;
    } catch (e) { Grab.log('error', String(e)); }
  }, [app.bump]);
  const busy = queue.some((d) => d.status === 'queued' || d.status === 'running');
  useEffect(() => { refresh(); if (!focused && !busy) return; const t = setInterval(refresh, busy ? 800 : 3000); return () => clearInterval(t); }, [focused, busy, refresh]);
  useEffect(() => { if (results.length) Grab.knownKeys(results.map((r) => r.key)).then((k) => setKnown(new Set(k))).catch(report); }, [results, app.version]);

  const sorted = useMemo(() => [...results].sort((a, b) => (sort === 'latest' ? b.createdAt - a.createdAt : sort === 'popular' ? b.likes - a.likes : 0)), [results, sort]);

  const fetchLink = (text: string) => {
    const t = parseTarget(text);
    if (!t) return Alert.alert('Unsupported link', 'Paste a TikTok or Instagram video, post, reel or profile URL.');
    if (t.type === 'profile' || t.type === 'other') return navigation.navigate('Browser', { url: t.url });
    setTab('media'); setFetching(t.url);
  };
  const enqueue = async (items: Item[], only?: number) => {
    const ready = items.filter((i) => i.files.length).map((i) => ({ ...i, files: only === undefined ? i.files : i.files.filter((f) => f.index === only), userAgent: i.userAgent ?? DESKTOP_UA }));
    if (!ready.length) return { added: 0, skipped: 0 };
    await Grab.requestNotifications();
    const r = await Grab.enqueue(ready);
    refresh();
    return r;
  };
  const download = async (items: Item[]) => {
    try {
      // Profile listings may only contain links; those are opened one at a time to obtain their media.
      const r = await enqueue(items);
      const links = items.filter((i) => !i.files.length && !(app.settings.skipDuplicates && known.has(i.key)));
      failures.current = [];
      setJobs(links.map((item) => ({ item, download: true })));
      setPicked(new Set());
      if (!links.length) { setTab('queue'); if (r.skipped) Alert.alert('Queued', `${r.added} file(s) added, ${r.skipped} already downloaded or queued.`); }
    } catch (e) { report(e); }
  };
  const retry = async (d: Download) => {
    // Media links are short-lived, so a retry first asks the post page for a fresh one.
    const pageUrl: string | undefined = (() => { try { return JSON.parse(d.meta).pageUrl; } catch { return undefined; } })();
    if (!pageUrl) return Grab.control('retry', [d.id]).then(refresh).catch(report);
    const item: Item = { key: d.item_key, platform: d.item_key.split(':')[0] as Item['platform'], pageUrl, username: '', name: '', avatar: '', description: d.filename, thumbnail: '', duration: 0, width: 0, height: 0, likes: 0, createdAt: 0, kind: 'video', files: [] };
    setJobs((j) => [...j, { item, download: true, only: d.idx }]);
  };

  const job = jobs[0];
  const nextJob = async (items: Item[], error?: string) => {
    const match = items.find((i) => i.key === job.item.key);
    try {
      if (match?.files.length) { addResults([match], DESKTOP_UA); if (job.download) await enqueue([{ ...match, userAgent: DESKTOP_UA }], job.only); }
      else failures.current.push(error ?? 'No media found');
    } catch (e) { report(e); }
    if (jobs.length === 1) {
      setTab('queue');
      if (failures.current.length) Alert.alert(`${failures.current.length} item(s) could not be fetched`, failures.current[0]);
      failures.current = [];
    }
    setJobs((j) => j.slice(1));
  };

  const columns = grid ? 3 : 1;
  const cell = (width - 24) / 3;
  const selected = results.filter((r) => picked.has(r.key));
  const toggle = (key: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(key)) n.add(key); return n; });
  const active = queue.filter((d) => d.status === 'queued' || d.status === 'running').length;
  const color = { queued: c.dim, running: c.accent, paused: c.dim, completed: c.ok, failed: c.danger, cancelled: c.dim };

  const media = ({ item }: { item: Item }) => {
    const on = picked.has(item.key);
    const info = `${item.kind}${item.files.length > 1 ? ` ×${item.files.length}` : ''}${item.duration ? ` · ${clock(item.duration * 1000)}` : ''}${item.width ? ` · ${item.width}×${item.height}` : ''}`;
    const check = <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? c.accent : '#fff'} />;
    if (grid) return (
      <Pressable accessibilityLabel={item.description || item.key} onPress={() => toggle(item.key)} style={{ width: cell, padding: 2 }}>
        <Image source={item.thumbnail || null} style={{ height: cell * 1.35, backgroundColor: c.card, borderRadius: 6 }} contentFit="cover" />
        <View style={{ position: 'absolute', right: 6, top: 6 }}>{check}</View>
        <Text numberOfLines={1} style={{ color: c.text, fontSize: 11 }}>{item.username ? `@${item.username}` : item.platform}</Text>
        <Text numberOfLines={1} style={{ color: known.has(item.key) ? c.ok : c.dim, fontSize: 10 }}>{known.has(item.key) ? '✓ downloaded' : info}</Text>
      </Pressable>
    );
    return (
      <Pressable onPress={() => toggle(item.key)} style={{ flexDirection: 'row', gap: 10, paddingVertical: 6, alignItems: 'center' }}>
        <Image source={item.thumbnail || null} style={{ width: 56, height: 76, backgroundColor: c.card, borderRadius: 6 }} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={{ color: c.text }}>{item.description || item.key}</Text>
          <Text style={{ color: c.dim, fontSize: 12 }}>@{item.username || '?'} {item.name}</Text>
          <Text style={{ color: known.has(item.key) ? c.ok : c.dim, fontSize: 12 }}>{info}{known.has(item.key) ? ' · downloaded' : ''}</Text>
        </View>
        <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? c.accent : c.dim} />
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingHorizontal: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, borderRadius: 10, paddingHorizontal: 10 }}>
          <TextInput value={input} onChangeText={setInput} placeholder="Paste a TikTok or Instagram link" placeholderTextColor={c.dim} autoCapitalize="none" autoCorrect={false}
            onSubmitEditing={() => fetchLink(input)} style={{ flex: 1, color: c.text, paddingVertical: 10 }} />
          <IconBtn label="Paste" name="clipboard-outline" onPress={() => Grab.clipboard().then((t) => { setInput(t); if (parseTarget(t)) fetchLink(t); }).catch(report)} />
          <IconBtn label="Fetch" name="arrow-forward-circle" color={c.accent} size={28} onPress={() => fetchLink(input)} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Btn title="TikTok" icon="logo-tiktok" onPress={() => navigation.navigate('Browser', { url: 'https://www.tiktok.com/' })} /></View>
          <View style={{ flex: 1 }}><Btn title="Instagram" icon="logo-instagram" onPress={() => navigation.navigate('Browser', { url: 'https://www.instagram.com/' })} /></View>
        </View>
      </View>
      <Chips>
        <Chip title={`Media (${results.length})`} on={tab === 'media'} onPress={() => setTab('media')} />
        <Chip title={`Queue${active ? ` (${active})` : ''}`} on={tab === 'queue'} onPress={() => setTab('queue')} />
      </Chips>

      {(fetching || job) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
          <Text style={{ color: c.accent, flex: 1 }}>{fetching ? 'Fetching media info…' : `Fetching ${jobs.length} remaining item(s)…`}</Text>
          {fetching ? <Btn title="Open in browser" onPress={() => { const url = fetching; setFetching(''); navigation.navigate('Browser', { url }); }} /> : null}
          <Btn title="Stop" onPress={() => { setFetching(''); setJobs([]); }} />
        </View>
      )}
      {!!fetching && <Resolver key={fetching} url={fetching} onDone={(items, error) => {
        const url = fetching; setFetching('');
        if (items.length) { addResults(items, DESKTOP_UA); setPicked(new Set(items.map((i) => i.key))); setInput(''); }
        else Alert.alert('Could not get this media', error, [{ text: 'Close' }, { text: 'Open in browser', onPress: () => navigation.navigate('Browser', { url }) }]);
      }} />}
      {job && !fetching && <Resolver key={job.item.key + jobs.length} url={job.item.pageUrl} onDone={nextJob} />}

      {tab === 'media' ? (
        results.length === 0 ? <Empty icon="link-outline" title="Nothing fetched yet" text="Paste a post link, or open TikTok / Instagram, browse to a video or profile and tap Grab. Download only content you have the right to save." /> : (
          <>
            <Chips>
              <Chip title="Select all" on={picked.size === results.length} onPress={() => setPicked(picked.size === results.length ? new Set() : new Set(results.map((r) => r.key)))} />
              <Chip title="Select new" on={false} onPress={() => setPicked(new Set(results.filter((r) => !known.has(r.key)).map((r) => r.key)))} />
              <Chip title="Latest" on={sort === 'latest'} onPress={() => setSort(sort === 'latest' ? 'found' : 'latest')} />
              <Chip title="Popular" on={sort === 'popular'} onPress={() => setSort(sort === 'popular' ? 'found' : 'popular')} />
              <Chip title={grid ? 'List view' : 'Grid view'} on={false} onPress={() => setGrid(!grid)} />
              <Chip title="Clear" on={false} onPress={() => { clearResults(); setPicked(new Set()); }} />
            </Chips>
            <FlatList key={columns} data={sorted} numColumns={columns} keyExtractor={(i) => i.key} renderItem={media} extraData={[picked, known]} contentContainerStyle={{ paddingHorizontal: 12 }} />
            <View style={{ flexDirection: 'row', gap: 8, padding: 12 }}>
              <View style={{ flex: 1 }}><Btn title={`Download selected (${selected.length})`} kind="primary" disabled={!selected.length || !!job} onPress={() => download(selected)} /></View>
              <Btn title="All" disabled={!!job} onPress={() => download(results)} />
            </View>
          </>
        )
      ) : queue.length === 0 ? <Empty icon="cloud-download-outline" title="Queue is empty" text="Downloads and their progress appear here." /> : (
        <>
          <Chips>
            {(['pause', 'resume', 'cancel', 'clear'] as const).map((a) => (
              <Chip key={a} on={false} title={{ pause: 'Pause all', resume: 'Resume all', cancel: 'Stop all', clear: 'Clear finished' }[a]} onPress={() => Grab.control(a, []).then(refresh).catch(report)} />
            ))}
            <Chip title="Retry failed" on={false} onPress={() => queue.filter((d) => d.status === 'failed').forEach(retry)} />
          </Chips>
          <FlatList data={queue} keyExtractor={(d) => String(d.id)} contentContainerStyle={{ paddingHorizontal: 12 }} renderItem={({ item: d }) => {
            const pct = d.total ? Math.floor((d.bytes * 100) / d.total) : 0;
            const act = (a: 'pause' | 'resume' | 'cancel') => Grab.control(a, [d.id]).then(refresh).catch(report);
            return (
              <View style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line, flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text numberOfLines={1} style={{ color: c.text }}>{d.filename}</Text>
                  <Text style={{ color: color[d.status], fontSize: 12 }}>
                    {d.status}{d.status === 'running' ? ` ${pct}% · ${bytes(d.speed)}/s ${eta(d.bytes, d.total, d.speed)}` : ''}{d.status === 'completed' ? ` · ${bytes(d.total)} in ${(d.duration_ms / 1000).toFixed(1)}s` : ''}
                  </Text>
                  {!!d.error && <Text style={{ color: c.danger, fontSize: 11 }}>{d.error}</Text>}
                  {(d.status === 'running' || d.status === 'paused') && <View style={{ height: 3, backgroundColor: c.line }}><View style={{ height: 3, width: `${pct}%`, backgroundColor: c.accent }} /></View>}
                </View>
                {(d.status === 'running' || d.status === 'queued') && <IconBtn label="Pause" name="pause" onPress={() => act('pause')} />}
                {d.status === 'paused' && <IconBtn label="Resume" name="play" onPress={() => act('resume')} />}
                {(d.status === 'failed' || d.status === 'cancelled') && <IconBtn label="Retry" name="refresh" onPress={() => retry(d)} />}
                {d.status !== 'completed' && d.status !== 'cancelled' && <IconBtn label="Stop" name="close" onPress={() => act('cancel')} />}
              </View>
            );
          }} />
        </>
      )}
    </View>
  );
}
