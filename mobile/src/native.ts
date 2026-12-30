import { requireNativeModule } from 'expo';
import type { Item, Quality } from './extract/parse';

export type Media = {
  id: number; uri: string; item_key: string | null; idx: number; platform: string; creator_id: number | null; kind: 'video' | 'photo';
  filename: string; size: number; mime: string; duration_ms: number; width: number; height: number; description: string;
  source_url: string; popularity: number; downloaded_at: number; liked: number; saved: number; position_ms: number; origin: string;
  username: string | null; creator_name: string | null; avatar: string | null; tags: string | null;
};
export type Filter = {
  kind?: 'video' | 'photo'; liked?: boolean; saved?: boolean; followed?: boolean; creatorId?: number; tag?: string; collection?: string;
  search?: string; sort?: 'newest' | 'oldest' | 'name' | 'size' | 'popular' | 'created'; limit?: number; offset?: number;
};
export type Download = {
  id: number; item_key: string; idx: number; filename: string; kind: string; status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  bytes: number; total: number; speed: number; attempts: number; error: string; duration_ms: number; meta: string;
};
export type Creator = { id: number; platform: string; username: string; name: string; avatar: string; followed: number; count: number; saved_count: number; bytes: number };
export type Named = { name: string; count: number };
export type Settings = { quality: Quality; concurrency: number; retries: number; skipDuplicates: boolean; notifications: boolean; theme: 'system' | 'light' | 'dark'; grid: number };
export const DEFAULTS: Settings = { quality: 'highest', concurrency: 2, retries: 3, skipDuplicates: true, notifications: true, theme: 'system', grid: 3 };

type Native = {
  listMedia(f: Filter): Promise<Media[]>;
  setFlag(id: number, flag: 'liked' | 'saved', on: boolean): Promise<void>;
  setPosition(id: number, ms: number): Promise<void>;
  addTag(ids: number[], name: string): Promise<void>;
  removeTag(id: number, name: string): Promise<void>;
  addToCollection(ids: number[], name: string): Promise<void>;
  removeFromCollection(ids: number[], name: string): Promise<void>;
  moveToCreator(ids: number[], username: string): Promise<void>;
  listTags(): Promise<Named[]>;
  listCollections(): Promise<Named[]>;
  listCreators(): Promise<Creator[]>;
  follow(id: number, on: boolean): Promise<void>;
  removeMedia(ids: number[], deleteFiles: boolean): Promise<number>;
  enqueue(items: (Item & { userAgent: string })[]): Promise<{ added: number; skipped: number }>;
  listDownloads(): Promise<Download[]>;
  knownKeys(keys: string[]): Promise<string[]>;
  control(action: 'pause' | 'resume' | 'retry' | 'cancel' | 'clear', ids: number[]): Promise<void>;
  pickFolder(): Promise<string | null>;
  scanLibrary(tree: string): Promise<Record<string, number | string>>;
  verifyLibrary(): Promise<number>;
  storageStats(): Promise<{ free: number; total: number; library: number; files: number; cache: number; partial: number; database: number; schema: number; lastMigration: Record<string, any> | null }>;
  clearCache(): Promise<void>;
  thumbnail(uri: string): Promise<string | null>;
  previewFrames(uri: string, intervalMs: number): Promise<{ timeMs: number; uri: string }[]>;
  exportFrames(uri: string, times: number[], name: string, tree: string | null): Promise<number>;
  exportFiles(ids: number[], tree: string): Promise<number>;
  share(ids: number[]): Promise<void>;
  readText(uri: string): Promise<string>;
  clipboard(): Promise<string>;
  backup(): Promise<string>;
  inspectBackup(text: string): Promise<{ createdAt: number; media: number; creators: number; downloads: number }>;
  restoreBackup(text: string): Promise<{ added: number; merged: number; unavailable: number }>;
  sessionStatus(): Promise<{ tiktok: boolean; instagram: boolean }>;
  importCookies(text: string): Promise<number>;
  signOut(domain: 'tiktok.com' | 'instagram.com'): Promise<void>;
  getSettings(): Promise<Partial<Settings>>;
  setSetting(key: string, value: string | number | boolean): Promise<void>;
  hasHevc(): Promise<boolean>;
  log(level: string, message: string): Promise<void>;
  listLogs(): Promise<{ ts: number; level: string; message: string }[]>;
  clearLogs(): Promise<void>;
  requestNotifications(): Promise<void>;
  addListener(event: 'onProgress', cb: (e: { task: string; done: number; total: number }) => void): { remove(): void };
};

export const Grab = requireNativeModule<Native>('GrabNative');
