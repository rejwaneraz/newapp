import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Alert, useColorScheme } from 'react-native';
import { DEFAULTS, Grab, Settings } from './native';
import type { Item } from './extract/parse';

const dark = { bg: '#0b0b10', card: '#17171f', text: '#f4f4f8', dim: '#9a9aa8', line: '#2a2a35', accent: '#ff3b6b', danger: '#ff5a4f', ok: '#35c98a' };
const light: typeof dark = { bg: '#f6f6f9', card: '#ffffff', text: '#15151c', dim: '#66667a', line: '#e3e3ea', accent: '#e11d54', danger: '#d92d20', ok: '#0f9d68' };
export type Colors = typeof dark;

type Ctx = {
  c: Colors; isDark: boolean; settings: Settings; setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  version: number; bump: () => void; results: Item[]; addResults: (items: Item[], ua: string) => void; clearResults: () => void; hevc: boolean;
};
const Context = createContext<Ctx>(null as never);
export const useApp = () => useContext(Context);

/** Surface every failed native call instead of swallowing it. */
export function report(e: unknown, title = 'Something went wrong') {
  const message = e instanceof Error ? e.message : String(e);
  Grab.log('error', `${title}: ${message}`).catch(() => {});
  Alert.alert(title, message);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [version, setVersion] = useState(0);
  const [results, setResults] = useState<Item[]>([]);
  const [hevc, setHevc] = useState(false);

  useEffect(() => {
    Grab.getSettings().then((s) => setSettings({ ...DEFAULTS, ...s })).catch(report);
    Grab.hasHevc().then(setHevc).catch(() => {});
  }, [version]);

  const setSetting = useCallback(<K extends keyof Settings>(k: K, v: Settings[K]) => {
    setSettings((s) => ({ ...s, [k]: v }));
    Grab.setSetting(k, v).catch(report);
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const addResults = useCallback((items: Item[], userAgent: string) => {
    setResults((old) => {
      const map = new Map(old.map((i) => [i.key, i]));
      for (const i of items) if (!map.get(i.key)?.files.length || i.files.length) map.set(i.key, { ...i, userAgent });
      return [...map.values()];
    });
  }, []);
  const clearResults = useCallback(() => setResults([]), []);
  const isDark = settings.theme === 'system' ? system !== 'light' : settings.theme === 'dark';

  return (
    <Context.Provider value={{ c: isDark ? dark : light, isDark, settings, setSetting, version, bump, results, addResults, clearResults, hevc }}>
      {children}
    </Context.Provider>
  );
}
