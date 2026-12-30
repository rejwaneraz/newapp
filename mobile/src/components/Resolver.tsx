import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { useApp } from '../app-context';
import { collect, DESKTOP_UA, HOOK } from '../extract/inject';
import { Item, parseCapture } from '../extract/parse';

const REASONS: Record<string, string> = {
  verification: 'The site is asking for a human verification. Open it in the browser, complete it, then try again.',
  login: 'This content requires signing in. Open it in the browser and sign in.',
  private: 'This account is private. Only accounts that follow it can see its posts.',
  unavailable: 'This post or profile is unavailable or does not exist.',
};

/** Loads one post page off-screen and reads the media data the page was given. Mount with a new key per URL. */
export function Resolver({ url, onDone }: { url: string; onDone: (items: Item[], error?: string) => void }) {
  const { settings, hevc } = useApp();
  const web = useRef<WebView>(null);
  const state = useRef({ done: false, blocked: '', partial: [] as Item[] });
  const tag = useRef(String(Math.random()));

  const finish = (items: Item[], error?: string) => {
    if (state.current.done) return;
    state.current.done = true;
    onDone(items, error);
  };
  useEffect(() => {
    const poll = setInterval(() => web.current?.injectJavaScript(collect(tag.current)), 1200);
    const timeout = setTimeout(() => finish(state.current.partial,
      state.current.partial.some((i) => i.files.length) ? undefined : REASONS[state.current.blocked] ?? 'No downloadable media was found. It may be restricted, removed, or need sign-in — try “Open in browser”.'), 25000);
    return () => { clearInterval(poll); clearTimeout(timeout); state.current.done = true; };
  }, []);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(e.nativeEvent.data);
      if (data.tag !== tag.current) return;
      const items = parseCapture({ ...data, url: data.url }, { quality: settings.quality, hevc });
      state.current.blocked = data.blocked ?? '';
      if (items.length) state.current.partial = items;
      if (items.some((i) => i.files.length)) finish(items);
      else if (data.blocked === 'private' || data.blocked === 'unavailable') finish([], REASONS[data.blocked]);
    } catch { /* ignore malformed messages from the page */ }
  };

  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 360, height: 640, left: -1000, opacity: 0 }}>
      <WebView ref={web} source={{ uri: url }} userAgent={DESKTOP_UA} originWhitelist={['https://*']} injectedJavaScriptBeforeContentLoaded={HOOK}
        onMessage={onMessage} sharedCookiesEnabled thirdPartyCookiesEnabled mediaPlaybackRequiresUserAction
        onError={(e) => finish([], `Could not load the page: ${e.nativeEvent.description}`)} />
    </View>
  );
}
