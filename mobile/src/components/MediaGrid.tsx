import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { Filter, Grab, Media } from '../native';
import { report, useApp } from '../app-context';
import { bytes, clock } from '../format';
import { Btn, Empty, IconBtn, Loading } from './ui';
import { MediaActions, Thumb, useThumb } from './media';

const PAGE = 60;

function Row({ m, selected }: { m: Media; selected?: boolean }) {
  const { c } = useApp();
  const uri = useThumb(m);
  return (
    <View style={{ flexDirection: 'row', gap: 10, padding: 8, alignItems: 'center', backgroundColor: selected ? c.line : undefined }}>
      <Image source={uri} style={{ width: 52, height: 68, borderRadius: 6, backgroundColor: c.card }} recyclingKey={String(m.id)} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={2} style={{ color: c.text }}>{m.description || m.filename}</Text>
        <Text numberOfLines={1} style={{ color: c.dim, fontSize: 12 }}>{m.username ? `@${m.username} · ` : ''}{bytes(m.size)}{m.kind === 'video' ? ` · ${clock(m.duration_ms)}` : ''} · {new Date(m.downloaded_at).toLocaleDateString()}</Text>
      </View>
    </View>
  );
}

/** Paged grid/list with multi-select, used by the library and creator profiles. */
export function MediaGrid({ filter, list, header }: { filter: Filter; list?: boolean; header?: React.ReactElement }) {
  const { c, settings, version } = useApp();
  const nav = useNavigation<any>();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const [items, setItems] = useState<Media[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [actions, setActions] = useState(false);
  const [tick, setTick] = useState(0);
  const count = useRef(PAGE);
  const request = useRef(0);
  const end = useRef(false);
  const key = JSON.stringify(filter);

  const load = useCallback(async () => {
    const mine = ++request.current;
    const rows = await Grab.listMedia({ ...filter, limit: count.current, offset: 0 });
    if (mine !== request.current) return;
    end.current = rows.length < count.current;
    setItems(rows);
  }, [key]);
  useEffect(() => { count.current = PAGE; setSelected(new Set()); }, [key]);
  useEffect(() => { if (focused) load().catch(report); }, [focused, load, version, tick]);
  useEffect(() => {
    if (!selected.size || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setSelected(new Set()); return true; });
    return () => sub.remove();
  }, [selected.size, focused]);

  const selecting = selected.size > 0;
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const open = (m: Media, index: number) => (selecting ? toggle(m.id) : nav.navigate('Viewer', { filter, index }));
  const selectAll = () => Grab.listMedia({ ...filter, limit: 100000, offset: 0 }).then((all) => setSelected(new Set(all.map((m) => m.id)))).catch(report);
  const chosen = () => (items ?? []).filter((m) => selected.has(m.id));
  const columns = list ? 1 : settings.grid;
  // Selection may include rows beyond the loaded page; load them all so actions cover every id.
  const openActions = async () => {
    if (chosen().length < selected.size) { count.current = 100000; await load().catch(report); }
    setActions(true);
  };

  return (
    <View style={{ flex: 1 }}>
      {selecting && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 4 }}>
          <IconBtn label="Cancel selection" name="close" onPress={() => setSelected(new Set())} />
          <Text style={{ color: c.text, flex: 1, fontWeight: '700' }}>{selected.size} selected</Text>
          <Btn title="Select all" onPress={selectAll} />
          <Btn title="Actions" kind="primary" onPress={openActions} />
        </View>
      )}
      {items === null ? <Loading /> : (
        <FlatList key={columns} data={items} numColumns={columns} keyExtractor={(m) => String(m.id)} extraData={selected} ListHeaderComponent={header}
          windowSize={7} removeClippedSubviews
          onEndReachedThreshold={1} onEndReached={() => { if (!end.current && items.length >= count.current) { count.current += PAGE; load().catch(report); } }}
          ListEmptyComponent={<Empty icon="folder-open-outline" title="Nothing here" text="No media matches this view." />}
          renderItem={({ item, index }) => list ? (
            <Pressable onPress={() => open(item, index)} onLongPress={() => toggle(item.id)}><Row m={item} selected={selected.has(item.id)} /></Pressable>
          ) : <Thumb m={item} size={width / columns} selected={selecting ? selected.has(item.id) : undefined} onPress={() => open(item, index)} onLongPress={() => toggle(item.id)} />} />
      )}
      <MediaActions items={chosen()} visible={actions} onClose={() => setActions(false)} onChanged={() => { setSelected(new Set()); setTick((t) => t + 1); }} />
    </View>
  );
}
