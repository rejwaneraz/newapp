import React, { useEffect, useRef, useState } from 'react';
import { AppState, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { Grab, Media } from '../native';
import { report } from '../app-context';
import { clock } from '../format';
import { MediaActions, useThumb } from './media';
import { IconBtn, IconName } from './ui';

/** Only the visible page owns an ExoPlayer; it is released as soon as the page scrolls away. */
function Video({ m, paused, onTap }: { m: Media; paused: boolean; onTap: () => void }) {
  const view = useRef<VideoView>(null);
  const [time, setTime] = useState(0);
  const [error, setError] = useState('');
  const [full, setFull] = useState(false);
  const [width, setWidth] = useState(1);
  const resume = m.duration_ms > 30000 && m.position_ms < m.duration_ms - 3000 ? m.position_ms : 0;
  const last = useRef(resume);
  const player = useVideoPlayer(m.uri, (p) => { p.loop = true; p.timeUpdateEventInterval = 0.25; if (resume) p.currentTime = resume / 1000; });

  useEffect(() => { if (paused) player.pause(); else player.play(); }, [paused, player]);
  useEffect(() => {
    const a = player.addListener('timeUpdate', (e) => { last.current = e.currentTime * 1000; setTime(last.current); });
    const b = player.addListener('statusChange', (e) => { if (e.status === 'error') { setError(e.error?.message ?? 'Cannot play this file'); Grab.log('error', `Playback ${m.filename}: ${e.error?.message}`); } });
    return () => { a.remove(); b.remove(); Grab.setPosition(m.id, last.current).catch(() => {}); };
  }, [player, m.id, m.filename]);

  const seek = (x: number) => {
    const t = Math.min(1, Math.max(0, x / width)) * m.duration_ms;
    player.currentTime = t / 1000; setTime(t);
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView ref={view} player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={full}
        onFullscreenEnter={() => setFull(true)} onFullscreenExit={() => setFull(false)} surfaceType="textureView" />
      <Pressable accessibilityLabel="Play or pause, double tap to like" style={StyleSheet.absoluteFill} onPress={onTap} />
      {paused && <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.center]}><Ionicons name="play" size={72} color="rgba(255,255,255,0.7)" /></View>}
      {!!error && <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.center]}><Text style={{ color: '#fff', padding: 24, textAlign: 'center' }}>{error}</Text></View>}
      <View style={s.tools}>
        <Text style={s.time}>{clock(time)} / {clock(m.duration_ms)}</Text>
        <IconBtn label="Fullscreen" name="expand" color="#fff" onPress={() => view.current?.enterFullscreen().catch(report)} />
      </View>
      <View style={s.seek} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false} onResponderGrant={(e) => seek(e.nativeEvent.locationX)} onResponderMove={(e) => seek(e.nativeEvent.pageX - 12)}>
        <View pointerEvents="none" style={s.track}><View style={{ width: `${m.duration_ms ? Math.min(100, (time / m.duration_ms) * 100) : 0}%`, height: 3, backgroundColor: '#ff3b6b' }} /></View>
      </View>
    </View>
  );
}

function Page({ m, height, active, onChanged }: { m: Media; height: number; active: boolean; onChanged: () => void }) {
  const nav = useNavigation<any>();
  const thumb = useThumb(m);
  const [liked, setLiked] = useState(!!m.liked);
  const [saved, setSaved] = useState(!!m.saved);
  const [paused, setPaused] = useState(false);
  const [more, setMore] = useState(false);
  const tap = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setLiked(!!m.liked); setSaved(!!m.saved); }, [m.liked, m.saved]);
  useEffect(() => { if (!active) setPaused(false); }, [active]);
  useEffect(() => () => { if (tap.current) clearTimeout(tap.current); }, []);

  const flag = (f: 'liked' | 'saved', on: boolean) => { (f === 'liked' ? setLiked : setSaved)(on); Grab.setFlag(m.id, f, on).then(() => { m[f] = on ? 1 : 0; }).catch(report); };
  const onTap = () => {
    if (tap.current) { clearTimeout(tap.current); tap.current = null; flag('liked', true); return; }
    tap.current = setTimeout(() => { tap.current = null; setPaused((p) => !p); }, 260);
  };
  const Action = ({ icon, label, onPress, color = '#fff' }: { icon: IconName; label: string; onPress: () => void; color?: string }) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ alignItems: 'center' }}>
      <Ionicons name={icon} size={30} color={color} /><Text style={s.small}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ height, backgroundColor: '#000' }}>
      {m.kind === 'video' && active ? <Video m={m} paused={paused} onTap={onTap} /> : (
        <Pressable style={StyleSheet.absoluteFill} onPress={() => m.kind === 'photo' && onTap()}>
          <Image source={thumb} style={StyleSheet.absoluteFill} contentFit="contain" />
        </Pressable>
      )}
      <View style={s.side}>
        <Action icon={liked ? 'heart' : 'heart-outline'} label="Like" color={liked ? '#ff3b6b' : '#fff'} onPress={() => flag('liked', !liked)} />
        <Action icon={saved ? 'bookmark' : 'bookmark-outline'} label="Save" onPress={() => flag('saved', !saved)} />
        <Action icon="ellipsis-horizontal" label="More" onPress={() => { setPaused(true); setMore(true); }} />
      </View>
      <View style={s.info} pointerEvents="box-none">
        <Pressable disabled={!m.creator_id} onPress={() => nav.navigate('Creator', { id: m.creator_id })}>
          <Text style={[s.white, { fontWeight: '700', fontSize: 16 }]}>{m.username ? `@${m.username}` : 'Unknown creator'}</Text>
        </Pressable>
        <Text numberOfLines={2} style={s.white}>{m.description || m.filename}</Text>
        {!!m.tags && <Text numberOfLines={1} style={[s.white, { fontWeight: '600' }]}>{m.tags.split(',').map((t) => `#${t}`).join(' ')}</Text>}
      </View>
      <MediaActions items={[m]} visible={more} onClose={() => setMore(false)} onChanged={onChanged} />
    </View>
  );
}

export function Pager({ items, initialIndex = 0, onEndReached, onChanged }: { items: Media[]; initialIndex?: number; onEndReached?: () => void; onChanged: () => void }) {
  const [height, setHeight] = useState(0);
  const [index, setIndex] = useState(initialIndex);
  const [foreground, setForeground] = useState(true);
  const focused = useIsFocused();
  useEffect(() => { const sub = AppState.addEventListener('change', (st) => setForeground(st === 'active')); return () => sub.remove(); }, []);
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      {height > 0 && (
        <FlatList data={items} keyExtractor={(m) => String(m.id)} pagingEnabled showsVerticalScrollIndicator={false}
          initialScrollIndex={Math.min(initialIndex, Math.max(0, items.length - 1))} getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          windowSize={3} initialNumToRender={1} maxToRenderPerBatch={2} extraData={`${index}${focused}${foreground}`}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.y / height))}
          onEndReached={onEndReached} onEndReachedThreshold={2}
          renderItem={({ item, index: i }) => <Page m={item} height={height} active={i === Math.min(index, items.length - 1) && focused && foreground} onChanged={onChanged} />} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  white: { color: '#fff', textShadowColor: '#000', textShadowRadius: 4 },
  small: { color: '#fff', fontSize: 11, textShadowColor: '#000', textShadowRadius: 4 },
  side: { position: 'absolute', right: 10, bottom: 90, gap: 20 },
  info: { position: 'absolute', left: 12, right: 72, bottom: 48, gap: 4 },
  tools: { position: 'absolute', right: 8, bottom: 22, flexDirection: 'row', alignItems: 'center', gap: 4 },
  time: { color: '#ddd', fontSize: 11 },
  seek: { position: 'absolute', left: 12, right: 12, bottom: 0, height: 22, justifyContent: 'center' },
  track: { height: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
});
