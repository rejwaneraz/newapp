import React, { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { Grab, Media } from '../native';
import { report, useApp } from '../app-context';
import { bytes, clock } from '../format';
import { Ask, Btn, Prompt, Sheet } from './ui';

export function useThumb(m: Media) {
  const [uri, setUri] = useState(m.kind === 'photo' ? m.uri : null);
  useEffect(() => {
    let live = true;
    if (m.kind === 'photo') setUri(m.uri);
    else { setUri(null); Grab.thumbnail(m.uri).then((u) => live && setUri(u)).catch(() => {}); }
    return () => { live = false; };
  }, [m.uri, m.kind]);
  return uri;
}

export function Thumb({ m, size, selected, onPress, onLongPress }: { m: Media; size: number; selected?: boolean; onPress: () => void; onLongPress?: () => void }) {
  const { c } = useApp();
  const uri = useThumb(m);
  return (
    <Pressable accessibilityLabel={m.description || m.filename} onPress={onPress} onLongPress={onLongPress} style={{ width: size, height: size * 1.4, padding: 1 }}>
      <View style={{ flex: 1, backgroundColor: c.card }}>
        <Image source={uri} style={{ flex: 1 }} contentFit="cover" recyclingKey={String(m.id)} />
        {m.kind === 'video' && <Text style={{ position: 'absolute', right: 4, bottom: 4, color: '#fff', fontSize: 11, textShadowColor: '#000', textShadowRadius: 4 }}>▶ {clock(m.duration_ms)}</Text>}
        {!!m.saved && <Ionicons name="bookmark" size={14} color="#fff" style={{ position: 'absolute', left: 4, bottom: 4 }} />}
        {m.origin.includes('missing') && <Text style={{ position: 'absolute', top: 4, left: 4, color: '#fff', backgroundColor: c.danger, fontSize: 10, paddingHorizontal: 4 }}>Missing</Text>}
        {selected !== undefined && <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={selected ? c.accent : '#fff'} style={{ position: 'absolute', right: 4, top: 4 }} />}
      </View>
    </Pressable>
  );
}

/** Contextual actions shared by the player and the library's multi-select. */
export function MediaActions({ items, visible, onClose, onChanged }: { items: Media[]; visible: boolean; onClose: () => void; onChanged: () => void }) {
  const { c, bump } = useApp();
  const nav = useNavigation<any>();
  const [ask, setAsk] = useState<Ask>(null);
  const [details, setDetails] = useState(false);
  const ids = items.map((i) => i.id);
  const one = items.length === 1 ? items[0] : null;
  const done = () => { bump(); onChanged(); };
  const run = (p: Promise<unknown>) => p.then(done).catch(report);

  const prompt = async (title: string, list: () => Promise<{ name: string }[]>, save: (v: string) => Promise<unknown>) => {
    const suggestions = (await list().catch(() => [])).map((x) => x.name).slice(0, 30);
    onClose(); setAsk({ title, suggestions, run: (v) => run(save(v)) });
  };
  const remove = (files: boolean) => {
    onClose();
    Alert.alert(files ? `Delete ${ids.length} file(s)?` : `Remove ${ids.length} from library?`,
      files ? 'The media files are permanently deleted from this phone.' : 'Only the library entry (with its tags and likes) is removed. Files stay on the phone.',
      [{ text: 'Cancel', style: 'cancel' }, { text: files ? 'Delete files' : 'Remove', style: 'destructive', onPress: () => Grab.removeMedia(ids, files).then((failed) => { done(); if (failed) Alert.alert('Not all deleted', `${failed} file(s) could not be deleted and were kept.`); }).catch(report) }]);
  };
  const exportTo = async () => {
    onClose();
    try { const tree = await Grab.pickFolder(); if (tree) Alert.alert('Export finished', `${await Grab.exportFiles(ids, tree)} of ${ids.length} file(s) copied.`); } catch (e) { report(e); }
  };

  return (
    <>
      <Sheet visible={visible} onClose={() => { setDetails(false); onClose(); }} title={one ? (one.description || one.filename).slice(0, 60) : `${items.length} selected`}>
        {details && one ? (
          <View style={{ gap: 6 }}>
            {[['File', one.filename], ['Type', one.mime], ['Size', bytes(one.size)], ['Resolution', `${one.width}×${one.height}`], ['Duration', one.kind === 'video' ? clock(one.duration_ms) : '—'],
              ['Creator', one.username ? `@${one.username}` : 'Unknown'], ['Downloaded', new Date(one.downloaded_at).toLocaleString()], ['Source', one.origin], ['Tags', one.tags ?? '—'], ['Description', one.description || '—']].map(([k, v]) => (
              <Text key={k} selectable style={{ color: c.text }}><Text style={{ color: c.dim }}>{k}: </Text>{v}</Text>
            ))}
            {one.tags?.split(',').map((t) => <Btn key={t} title={`Remove tag #${t}`} onPress={() => { setDetails(false); onClose(); run(Grab.removeTag(one.id, t)); }} />)}
          </View>
        ) : (
          <>
            <Btn title="Add tag" icon="pricetag-outline" onPress={() => prompt('Add tag', Grab.listTags, (v) => Grab.addTag(ids, v))} />
            <Btn title="Add to collection" icon="albums-outline" onPress={() => prompt('Add to collection', Grab.listCollections, (v) => Grab.addToCollection(ids, v))} />
            <Btn title="Remove from a collection" icon="remove-circle-outline" onPress={() => prompt('Remove from collection', Grab.listCollections, (v) => Grab.removeFromCollection(ids, v))} />
            <Btn title="Move to creator profile" icon="person-outline" onPress={() => prompt('Creator username', async () => (await Grab.listCreators()).map((x) => ({ name: x.username })), (v) => Grab.moveToCreator(ids, v))} />
            <Btn title="Share" icon="share-social-outline" onPress={() => { onClose(); Grab.share(ids).catch(report); }} />
            <Btn title="Export copies to a folder" icon="folder-open-outline" onPress={exportTo} />
            {one?.source_url ? <Btn title="Open original post" icon="open-outline" onPress={() => { onClose(); Linking.openURL(one.source_url).catch(report); }} /> : null}
            {one?.kind === 'video' && <Btn title="Export frames" icon="images-outline" onPress={() => { onClose(); nav.navigate('Frames', { media: one }); }} />}
            {one && <Btn title="Details" icon="information-circle-outline" onPress={() => setDetails(true)} />}
            <Btn title="Remove from library (keep files)" icon="close-outline" onPress={() => remove(false)} />
            <Btn title="Delete files" icon="trash-outline" kind="danger" onPress={() => remove(true)} />
          </>
        )}
      </Sheet>
      <Prompt ask={ask} onClose={() => setAsk(null)} />
    </>
  );
}
