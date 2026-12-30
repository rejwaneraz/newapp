import React, { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Creator as CreatorRow, Grab } from '../native';
import { report, useApp } from '../app-context';
import { bytes } from '../format';
import { Btn, Loading } from '../components/ui';
import { MediaGrid } from '../components/MediaGrid';

export function Creator({ route, navigation }: any) {
  const { c, version, bump } = useApp();
  const [x, setX] = useState<CreatorRow | null>(null);
  const id: number = route.params.id;
  useEffect(() => { Grab.listCreators().then((all) => setX(all.find((a) => a.id === id) ?? null)).catch(report); }, [id, version]);
  if (!x) return <View style={{ flex: 1, backgroundColor: c.bg }}><Loading /></View>;
  const profile = x.platform === 'instagram' ? `https://www.instagram.com/${x.username}/` : `https://www.tiktok.com/@${x.username}`;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <MediaGrid filter={{ creatorId: id }} header={
        <View style={{ alignItems: 'center', padding: 14, gap: 6 }}>
          <Image source={x.avatar || null} style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.card }} />
          <Text style={{ color: c.text, fontSize: 18, fontWeight: '700' }}>{x.name || x.username}</Text>
          <Text style={{ color: c.dim }}>@{x.username} · {x.count} downloaded · {x.saved_count} saved · {bytes(x.bytes)}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn title={x.followed ? 'Following' : 'Follow'} kind={x.followed ? 'plain' : 'primary'} onPress={() => { setX({ ...x, followed: x.followed ? 0 : 1 }); Grab.follow(id, !x.followed).then(bump).catch(report); }} />
            <Btn title="Fetch posts" icon="cloud-download-outline" onPress={() => navigation.navigate('Browser', { url: profile })} />
            <Btn title="Open" icon="open-outline" onPress={() => Linking.openURL(profile).catch(report)} />
          </View>
        </View>
      } />
    </View>
  );
}
