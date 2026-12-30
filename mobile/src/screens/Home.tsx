import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useIsFocused } from '@react-navigation/native';
import { Creator, Filter, Grab, Media } from '../native';
import { report, useApp } from '../app-context';
import { Btn, Chip, Chips, Empty, IconBtn, Loading } from '../components/ui';
import { Pager } from '../components/Pager';

const FEEDS = { 'For You': {}, Following: { followed: true }, Saved: { saved: true }, Recent: {} } satisfies Record<string, Filter>;
const PAGE = 30;

export function Home({ navigation }: any) {
  const { c, version } = useApp();
  const [feed, setFeed] = useState<keyof typeof FEEDS>('For You');
  const [items, setItems] = useState<Media[] | null>(null);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [round, setRound] = useState(0);
  const end = useRef(false);
  const loading = useRef(false);
  const request = useRef(0);
  const seen = useRef({ key: '', total: -1 });
  const focused = useIsFocused();

  const load = useCallback(async (offset: number) => {
    const mine = offset ? request.current : ++request.current;
    const page = await Grab.listMedia({ ...FEEDS[feed], sort: 'newest', limit: PAGE, offset });
    if (mine !== request.current) return;
    end.current = page.length < PAGE;
    // "For You" mixes each page; "Recent" keeps strict download order.
    if (feed === 'For You') for (let i = page.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [page[i], page[j]] = [page[j], page[i]]; }
    setItems((old) => (offset && old ? [...old, ...page] : page));
  }, [feed]);

  // Reload only when the feed or the library contents changed, so likes do not reshuffle what is on screen.
  useEffect(() => {
    if (!focused) return;
    (async () => {
      const stats = await Grab.storageStats();
      setCreators((await Grab.listCreators()).filter((x) => x.count > 0).slice(0, 20));
      const key = `${feed}:${round}`;
      if (seen.current.key !== key || seen.current.total !== stats.files) { seen.current = { key, total: stats.files }; setItems(null); await load(0); }
    })().catch(report);
  }, [focused, feed, round, version, load]);

  const more = () => { if (end.current || loading.current || !items) return; loading.current = true; load(items.length).catch(report).finally(() => { loading.current = false; }); };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 8 }}>
        <View style={{ flex: 1 }}><Chips>{(Object.keys(FEEDS) as (keyof typeof FEEDS)[]).map((f) => <Chip key={f} title={f} on={f === feed} onPress={() => setFeed(f)} />)}</Chips></View>
        <IconBtn label="Search" name="search" onPress={() => navigation.navigate('Library', { search: true })} />
        <IconBtn label="Refresh" name="refresh" onPress={() => setRound((r) => r + 1)} />
      </View>
      {creators.length > 0 && (
        <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 12, paddingBottom: 6 }} showsHorizontalScrollIndicator={false}>
          {creators.map((x) => (
            <Pressable key={x.id} onPress={() => navigation.navigate('Creator', { id: x.id })} style={{ alignItems: 'center', width: 52 }}>
              {x.avatar ? <Image source={x.avatar} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.card }} /> : (
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.text, fontWeight: '700' }}>{x.username.slice(0, 1).toUpperCase()}</Text></View>
              )}
              <Text numberOfLines={1} style={{ color: c.dim, fontSize: 10 }}>{x.username}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {items === null ? <Loading /> : items.length === 0 ? (
        <Empty icon="film-outline" title={feed === 'Following' ? 'Not following anyone yet' : feed === 'Saved' ? 'No saved videos' : 'Your offline feed is empty'}
          text={feed === 'Following' ? 'Open a creator and tap Follow to see their downloads here.' : feed === 'Saved' ? 'Tap Save on a video to collect it here.' : 'Download videos, or import your old TikTokGrab folder.'}>
          <Btn title="Add media" kind="primary" onPress={() => navigation.navigate('Add')} />
          <Btn title="Import old library" onPress={() => navigation.navigate('Settings', { importNow: Date.now() })} />
        </Empty>
      ) : <Pager key={`${feed}:${round}`} items={items} onEndReached={more} onChanged={() => setRound((r) => r + 1)} />}
    </View>
  );
}
