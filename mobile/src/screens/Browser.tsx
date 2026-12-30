import React, { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../app-context';
import { collect, DESKTOP_UA, HOOK } from '../extract/inject';
import { Item, parseCapture, parseTarget } from '../extract/parse';
import { Btn, IconBtn } from '../components/ui';

/** Real TikTok / Instagram web pages: sign in (password or QR, as the site offers), browse, then grab. */
export function Browser({ route, navigation }: any) {
  const { c, settings, hevc, addResults } = useApp();
  const inset = useSafeAreaInsets();
  const web = useRef<WebView>(null);
  const start: string = route.params.url;
  const [url, setUrl] = useState(start);
  const [desktop, setDesktop] = useState(start.includes('tiktok'));
  const [canBack, setCanBack] = useState(false);
  const [found, setFound] = useState<Item[]>([]);
  const [scrolling, setScrolling] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pageUrl = useRef(start);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (canBack) { web.current?.goBack(); return true; } return false; });
    return () => sub.remove();
  }, [canBack]);
  // Collect continuously so items are kept while the page recycles its DOM during scrolling.
  useEffect(() => { const poll = setInterval(() => web.current?.injectJavaScript(collect('browser')), 2000); return () => { clearInterval(poll); if (timer.current) clearInterval(timer.current); }; }, []);

  const scroll = () => {
    if (timer.current) { clearInterval(timer.current); timer.current = null; setScrolling(false); return; }
    let n = 0;
    setScrolling(true);
    timer.current = setInterval(() => {
      web.current?.injectJavaScript('window.scrollBy(0, window.innerHeight * 2); true;');
      if (++n >= 30) scroll();
    }, 1500);
  };
  const grab = () => {
    if (!found.length) return Alert.alert('Nothing found yet', 'Open a video, post or profile page and wait for it to load. Some content needs you to sign in first.');
    addResults(found, desktop ? DESKTOP_UA : '');
    navigation.goBack();
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Text numberOfLines={1} style={{ color: c.dim, paddingHorizontal: 12, paddingVertical: 4, fontSize: 12 }}>{url}</Text>
      <WebView key={String(desktop)} ref={web} source={{ uri: pageUrl.current }} userAgent={desktop ? DESKTOP_UA : undefined} originWhitelist={['https://*']}
        injectedJavaScriptBeforeContentLoaded={HOOK} sharedCookiesEnabled thirdPartyCookiesEnabled setSupportMultipleWindows={false}
        scalesPageToFit setBuiltInZoomControls setDisplayZoomControls={false}
        onNavigationStateChange={(n) => {
          setCanBack(n.canGoBack);
          if (n.url !== pageUrl.current) { pageUrl.current = n.url; setUrl(n.url); setFound([]); }
        }}
        onMessage={(e) => {
          try {
            const data = JSON.parse(e.nativeEvent.data);
            const items = parseCapture({ ...data, url: data.url }, { quality: settings.quality, hevc });
            if (!items.length) return;
            setFound((old) => {
              const map = new Map(old.map((i) => [i.key, i]));
              for (const i of items) if (!map.get(i.key)?.files.length || i.files.length) map.set(i.key, i);
              return [...map.values()];
            });
          } catch { /* ignore */ }
        }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, paddingBottom: inset.bottom + 8 }}>
        <IconBtn label="Back" name="arrow-back" onPress={() => web.current?.goBack()} />
        <IconBtn label="Reload" name="reload" onPress={() => web.current?.reload()} />
        <IconBtn label="Toggle desktop site" name={desktop ? 'desktop' : 'phone-portrait-outline'} onPress={() => setDesktop((d) => !d)} />
        <View style={{ flex: 1 }} />
        {parseTarget(url)?.type === 'profile' && <Btn title={scrolling ? 'Stop' : 'Load more'} icon={scrolling ? 'stop' : 'arrow-down'} onPress={scroll} />}
        <Btn kind="primary" icon="download-outline" title={`Grab (${found.length})`} onPress={grab} />
      </View>
    </View>
  );
}
