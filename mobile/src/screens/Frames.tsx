import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Grab, Media } from '../native';
import { report, useApp } from '../app-context';
import { clock } from '../format';
import { Btn, Chip, Chips, Loading } from '../components/ui';

export function Frames({ route }: any) {
  const media: Media = route.params.media;
  const { c } = useApp();
  const { width } = useWindowDimensions();
  const [every, setEvery] = useState(1000);
  const [frames, setFrames] = useState<{ timeMs: number; uri: string }[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [tree, setTree] = useState<string | null>(null);
  const [progress, setProgress] = useState('');

  useEffect(() => { setFrames(null); setPicked(new Set()); Grab.previewFrames(media.uri, every).then(setFrames).catch((e) => { setFrames([]); report(e, 'Could not read frames'); }); }, [every]);
  useEffect(() => { const sub = Grab.addListener('onProgress', (e) => { if (e.task === 'frames') setProgress(`Exporting ${e.done}/${e.total}`); }); return () => sub.remove(); }, []);

  const save = async (times: number[]) => {
    setProgress('Exporting…');
    try {
      const n = await Grab.exportFrames(media.uri, times, media.filename, tree);
      Alert.alert('Frames exported', `${n} PNG image(s) saved to ${tree ? 'the chosen folder' : 'Pictures/TikTokGrabV2'}.`);
    } catch (e) { report(e); }
    setProgress('');
  };
  const size = (width - 4) / 4;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Chips>
        {[100, 500, 1000, 2000, 5000].map((ms) => <Chip key={ms} title={`Every ${ms / 1000}s`} on={every === ms} onPress={() => setEvery(ms)} />)}
        <Chip title={tree ? 'To: chosen folder' : 'To: Pictures'} on={!!tree} onPress={() => (tree ? setTree(null) : Grab.pickFolder().then(setTree).catch(report))} />
      </Chips>
      {!frames ? <Loading text="Reading frames…" /> : (
        <FlatList data={frames} numColumns={4} keyExtractor={(f) => String(f.timeMs)} extraData={picked} contentContainerStyle={{ paddingHorizontal: 2 }} renderItem={({ item }) => (
          <Pressable onPress={() => setPicked((p) => { const n = new Set(p); if (!n.delete(item.timeMs)) n.add(item.timeMs); return n; })} style={{ width: size, height: size * 1.5, padding: 1 }}>
            <Image source={item.uri} style={{ flex: 1 }} contentFit="contain" cachePolicy="none" />
            <Text style={{ position: 'absolute', bottom: 2, left: 3, color: '#fff', fontSize: 10, textShadowColor: '#000', textShadowRadius: 3 }}>{clock(item.timeMs)}</Text>
            {picked.has(item.timeMs) && <Ionicons name="checkmark-circle" size={20} color={c.accent} style={{ position: 'absolute', top: 3, right: 3 }} />}
          </Pressable>
        )} />
      )}
      <View style={{ padding: 12, gap: 8 }}>
        {!!progress && <Text style={{ color: c.accent }}>{progress}</Text>}
        <Text style={{ color: c.dim, fontSize: 12 }}>Exports are full-resolution PNG. Previews are limited to 120 per video.</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Btn kind="primary" title={`Export selected (${picked.size})`} disabled={!picked.size || !!progress} onPress={() => save([...picked].sort((a, b) => a - b))} /></View>
          <Btn title="Export all shown" disabled={!frames?.length || !!progress} onPress={() => save(frames!.map((f) => f.timeMs))} />
        </View>
      </View>
    </View>
  );
}
