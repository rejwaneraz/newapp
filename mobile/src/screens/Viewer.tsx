import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Filter, Grab, Media } from '../native';
import { report } from '../app-context';
import { Loading } from '../components/ui';
import { Pager } from '../components/Pager';

export function Viewer({ route, navigation }: any) {
  const { filter, index } = route.params as { filter: Filter; index: number };
  const [items, setItems] = useState<Media[] | null>(null);
  const [round, setRound] = useState(0);
  const [start, setStart] = useState(index);
  const load = useCallback(() => Grab.listMedia({ ...filter, limit: index + 200, offset: 0 }).then((rows) => {
    if (!rows.length) return navigation.goBack();
    setStart((s) => Math.min(s, rows.length - 1));
    setItems(rows);
  }).catch(report), [filter, index]);
  useEffect(() => { load(); }, [load, round]);
  if (!items) return <View style={{ flex: 1, backgroundColor: '#000' }}><Loading /></View>;
  return <Pager key={items.map((i) => i.id).join()} items={items} initialIndex={start} onChanged={() => setRound((r) => r + 1)} />;
}
