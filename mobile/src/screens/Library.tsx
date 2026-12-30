import React, { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { useIsFocused } from '@react-navigation/native';
import { Creator, Filter, Grab, Named } from '../native';
import { report, useApp } from '../app-context';
import { bytes } from '../format';
import { Chip, Chips, Empty, IconBtn, Sheet, Btn } from '../components/ui';
import { MediaGrid } from '../components/MediaGrid';

const VIEWS: Record<string, Filter> = { All: {}, Videos: { kind: 'video' }, Photos: { kind: 'photo' }, Saved: { saved: true }, Liked: { liked: true } };
const SORTS = { newest: 'Newest downloads', oldest: 'Oldest downloads', created: 'Post date', popular: 'Most liked at source', name: 'File name', size: 'Largest' } as const;

export function Library({ route, navigation }: any) {
  const { c, version } = useApp();
  const [view, setView] = useState('All');
  const [group, setGroup] = useState<{ tag?: string; collection?: string }>({});
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<keyof typeof SORTS>('newest');
  const [list, setList] = useState(false);
  const [sheet, setSheet] = useState<'sort' | 'groups' | null>(null);
  const [tags, setTags] = useState<Named[]>([]);
  const [collections, setCollections] = useState<Named[]>([]);
  const [creators, setCreators] = useState<Creator[]>([]);
  const input = useRef<TextInput>(null);
  const focused = useIsFocused();

  useEffect(() => { if (route.params?.search) { setView('All'); setTimeout(() => input.current?.focus(), 300); navigation.setParams({ search: undefined }); } }, [route.params?.search]);
  useEffect(() => { const t = setTimeout(() => setQuery(search), 250); return () => clearTimeout(t); }, [search]);
  useEffect(() => {
    if (!focused) return;
    Promise.all([Grab.listTags(), Grab.listCollections(), Grab.listCreators()]).then(([t, k, cr]) => { setTags(t); setCollections(k); setCreators(cr); }).catch(report);
  }, [focused, version, view, sheet]);

  const filter: Filter = { ...(VIEWS[view] ?? {}), ...group, search: query || undefined, sort };
  const groupName = group.tag ? `#${group.tag}` : group.collection;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 4 }}>
        <TextInput ref={input} value={search} onChangeText={setSearch} placeholder="Search description, creator, #tag" placeholderTextColor={c.dim}
          style={{ flex: 1, color: c.text, backgroundColor: c.card, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }} />
        <IconBtn label="Sort" name="swap-vertical" onPress={() => setSheet('sort')} />
        <IconBtn label="Tags and collections" name="pricetags-outline" onPress={() => setSheet('groups')} />
        <IconBtn label="Grid or list" name={list ? 'grid-outline' : 'list'} onPress={() => setList(!list)} />
      </View>
      <Chips>
        {groupName ? <Chip title={`${groupName} ✕`} on onPress={() => setGroup({})} /> : null}
        {[...Object.keys(VIEWS), 'Creators'].map((v) => <Chip key={v} title={v} on={v === view} onPress={() => setView(v)} />)}
      </Chips>
      {view === 'Creators' ? (
        <FlatList data={creators.filter((x) => `${x.username} ${x.name}`.toLowerCase().includes(query.toLowerCase()))} keyExtractor={(x) => String(x.id)}
          ListEmptyComponent={<Empty icon="people-outline" title="No creators" text="Creators appear after you download or import media." />}
          renderItem={({ item: x }) => (
            <Pressable onPress={() => navigation.navigate('Creator', { id: x.id })} style={{ flexDirection: 'row', gap: 12, padding: 12, alignItems: 'center' }}>
              <Image source={x.avatar || null} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.card }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: '600' }}>@{x.username}</Text>
                <Text style={{ color: c.dim, fontSize: 12 }}>{x.platform} · {x.count} item(s) · {bytes(x.bytes)}{x.followed ? ' · following' : ''}</Text>
              </View>
            </Pressable>
          )} />
      ) : <MediaGrid filter={filter} list={list} />}

      <Sheet visible={sheet === 'sort'} title="Sort by" onClose={() => setSheet(null)}>
        {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => <Btn key={k} title={SORTS[k]} kind={k === sort ? 'primary' : 'plain'} onPress={() => { setSort(k); setSheet(null); }} />)}
      </Sheet>
      <Sheet visible={sheet === 'groups'} title="Tags and collections" onClose={() => setSheet(null)}>
        <Text style={{ color: c.dim }}>Collections</Text>
        {collections.map((k) => <Btn key={k.name} title={`${k.name} (${k.count})`} onPress={() => { setGroup({ collection: k.name }); setView('All'); setSheet(null); }} />)}
        <Text style={{ color: c.dim }}>Tags</Text>
        {tags.map((t) => <Btn key={t.name} title={`#${t.name} (${t.count})`} onPress={() => { setGroup({ tag: t.name }); setView('All'); setSheet(null); }} />)}
        {!tags.length && !collections.length && <Text style={{ color: c.dim }}>Long-press media, then use Actions to add tags or collections.</Text>}
      </Sheet>
    </View>
  );
}
