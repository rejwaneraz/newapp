/** Pure parsing of data a signed-in (or anonymous) browser page has already received. No request signing, no bypasses. */
export type Platform = 'tiktok' | 'instagram';
export type MediaFile = { index: number; url: string; kind: 'video' | 'photo'; ext: string; width?: number; height?: number };
export type Item = {
  key: string; platform: Platform; pageUrl: string; username: string; name: string; avatar: string; description: string;
  thumbnail: string; duration: number; width: number; height: number; likes: number; createdAt: number;
  kind: 'video' | 'photo' | 'slideshow'; files: MediaFile[]; userAgent?: string;
};
export type Capture = { url: string; blobs: string[]; links: { href: string; img?: string }[]; ogVideo?: string; blocked?: string };
export type Quality = 'highest' | 'h264' | 'smallest';
export type Opts = { quality: Quality; hevc: boolean };
export type Target = { platform: Platform; type: 'post' | 'profile' | 'short' | 'other'; id?: string; user?: string; url: string };

export function parseTarget(input: string): Target | null {
  const match = input.match(/https?:\/\/[^\s]+/i)?.[0] ?? (/^(www\.|vm\.|vt\.|m\.)?(tiktok|instagram)\.com\//i.test(input.trim()) ? `https://${input.trim()}` : null);
  if (!match) return null;
  const m = match.replace(/^http:/i, 'https:').match(/^https:\/\/([^/?#]+)([^?#]*)/i);
  if (!m) return null;
  const host = m[1].toLowerCase();
  const path = m[2] || '/';
  const url = `https://${host}${path}`;
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const post = path.match(/^\/@([^/]*)\/(?:video|photo)\/(\d+)/);
    if (post) return { platform: 'tiktok', type: 'post', user: post[1], id: post[2], url };
    if (/^(vm|vt)\./.test(host) || path.startsWith('/t/')) return { platform: 'tiktok', type: 'short', url };
    const user = path.match(/^\/@([^/]+)\/?$/);
    if (user) return { platform: 'tiktok', type: 'profile', user: user[1], url };
    return { platform: 'tiktok', type: 'other', url };
  }
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    const post = path.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
    if (post) return { platform: 'instagram', type: 'post', id: post[1], url };
    const user = path.match(/^\/([A-Za-z0-9._]+)\/?(reels\/?)?$/);
    if (user && !['explore', 'accounts', 'direct', 'stories', 'reels'].includes(user[1])) return { platform: 'instagram', type: 'profile', user: user[1], url };
    return { platform: 'instagram', type: 'other', url };
  }
  return null;
}

type Obj = Record<string, any>;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const https = (u: unknown): string => (typeof u === 'string' && u.startsWith('https://') ? u : '');
const firstUrl = (list: unknown): string => (Array.isArray(list) ? list.map(https).find(Boolean) ?? '' : '');

function tiktokVideo(v: Obj, o: Opts): MediaFile | null {
  const options: { url: string; w: number; h: number; rate: number; hevc: boolean }[] = [];
  for (const b of v.bitrateInfo ?? []) {
    const url = firstUrl(b?.PlayAddr?.UrlList);
    if (url) options.push({ url, w: num(b.PlayAddr.Width), h: num(b.PlayAddr.Height), rate: num(b.Bitrate), hevc: /h265|hvc|bytevc/i.test(b.CodecType ?? '') });
  }
  if (!options.length && https(v.playAddr)) options.push({ url: v.playAddr, w: num(v.width), h: num(v.height), rate: num(v.bitrate), hevc: /h265|hvc/i.test(v.codecType ?? '') });
  let usable = options.filter((x) => (o.hevc && o.quality !== 'h264') || !x.hevc);
  if (!usable.length) usable = options;
  usable.sort((a, b) => b.w * b.h - a.w * a.h || b.rate - a.rate);
  const pick = o.quality === 'smallest' ? usable[usable.length - 1] : usable[0];
  return pick ? { index: 0, url: pick.url, kind: 'video', ext: 'mp4', width: pick.w, height: pick.h } : null;
}

function tiktokItem(n: Obj, o: Opts): Item | null {
  if (typeof n.id !== 'string' || !/^\d{8,}$/.test(n.id) || !n.author || !(n.video || n.imagePost)) return null;
  const author: Obj = typeof n.author === 'object' ? n.author : {};
  const username: string = author.uniqueId ?? (typeof n.author === 'string' ? n.author : '');
  const images: Obj[] = n.imagePost?.images ?? [];
  let files: MediaFile[] = images
    .map((im, i): MediaFile => ({ index: i, url: firstUrl(im?.imageURL?.urlList), kind: 'photo', ext: 'jpg', width: num(im.imageWidth), height: num(im.imageHeight) }))
    .filter((f) => f.url);
  if (!images.length && n.video) { const v = tiktokVideo(n.video, o); files = v ? [v] : []; }
  return {
    key: `tiktok:${n.id}`, platform: 'tiktok', username, name: author.nickname ?? '', avatar: https(author.avatarThumb),
    pageUrl: `https://www.tiktok.com/@${username}/${images.length ? 'photo' : 'video'}/${n.id}`,
    description: n.desc ?? '', thumbnail: https(n.video?.cover) || https(n.video?.originCover) || files[0]?.url || '',
    duration: images.length ? 0 : num(n.video?.duration), width: files[0]?.width ?? 0, height: files[0]?.height ?? 0,
    likes: num(n.stats?.diggCount ?? n.statsV2?.diggCount), createdAt: num(n.createTime) * 1000,
    kind: images.length > 1 ? 'slideshow' : images.length ? 'photo' : 'video', files,
  };
}

function best(list: Obj[] | undefined, smallest: boolean): Obj | undefined {
  const s = (list ?? []).filter((c) => https(c?.url)).sort((a, b) => num(b.width) * num(b.height) - num(a.width) * num(a.height));
  return smallest ? s[s.length - 1] : s[0];
}

function igFile(n: Obj, index: number, o: Opts): MediaFile | null {
  const video = best(n.video_versions, o.quality === 'smallest');
  if (video) return { index, url: video.url, kind: 'video', ext: 'mp4', width: num(video.width), height: num(video.height) };
  if (https(n.video_url)) return { index, url: n.video_url, kind: 'video', ext: 'mp4', width: num(n.dimensions?.width), height: num(n.dimensions?.height) };
  // A video whose stream is not exposed must not be silently saved as its cover picture.
  if (n.is_video || n.media_type === 2) return null;
  const image = best(n.image_versions2?.candidates, false);
  if (image) return { index, url: image.url, kind: 'photo', ext: 'jpg', width: num(image.width), height: num(image.height) };
  if (https(n.display_url)) return { index, url: n.display_url, kind: 'photo', ext: 'jpg', width: num(n.dimensions?.width), height: num(n.dimensions?.height) };
  return null;
}

function instagramItem(n: Obj, o: Opts): Item | null {
  const code = n.code ?? n.shortcode;
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{5,}$/.test(code)) return null;
  if (!(n.image_versions2 || n.video_versions || n.carousel_media || n.display_url || n.video_url || n.edge_sidecar_to_children)) return null;
  const children: Obj[] = n.carousel_media ?? n.edge_sidecar_to_children?.edges?.map((e: Obj) => e.node) ?? [];
  const parts = children.length ? children : [n];
  const files = parts.map((c, i) => igFile(c, i, o)).filter((f): f is MediaFile => !!f);
  const user: Obj = n.user ?? n.owner ?? {};
  return {
    key: `instagram:${code}`, platform: 'instagram', pageUrl: `https://www.instagram.com/p/${code}/`,
    username: user.username ?? '', name: user.full_name ?? '', avatar: https(user.profile_pic_url),
    description: n.caption?.text ?? n.edge_media_to_caption?.edges?.[0]?.node?.text ?? '',
    thumbnail: https(best(n.image_versions2?.candidates, true)?.url) || https(n.display_url) || https(children[0]?.display_url) || https(best(children[0]?.image_versions2?.candidates, true)?.url),
    duration: num(n.video_duration), width: files[0]?.width ?? 0, height: files[0]?.height ?? 0,
    likes: num(n.like_count ?? n.edge_media_preview_like?.count), createdAt: num(n.taken_at ?? n.taken_at_timestamp) * 1000,
    kind: children.length > 1 ? 'slideshow' : files[0]?.kind === 'photo' ? 'photo' : 'video', files,
  };
}

export function parseCapture(c: Capture, o: Opts): Item[] {
  const target = parseTarget(c.url);
  if (!target) return [];
  const found = new Map<string, Item>();
  const add = (i: Item) => { const old = found.get(i.key); if (!old || i.files.length > old.files.length) found.set(i.key, i); };
  const walk = (n: unknown, depth: number) => {
    if (depth > 40 || !n || typeof n !== 'object') return;
    if (!Array.isArray(n)) {
      const item = target.platform === 'tiktok' ? tiktokItem(n as Obj, o) : instagramItem(n as Obj, o);
      if (item) add(item);
    }
    for (const v of Object.values(n as Obj)) walk(v, depth + 1);
  };
  for (const blob of c.blobs) {
    // Some endpoints prefix JSON with an anti-hijacking guard or send several documents line by line.
    for (const text of blob.startsWith('for (;;);') ? [blob.slice(9)] : [blob]) {
      try { walk(JSON.parse(text), 0); } catch { for (const line of text.split('\n')) { try { walk(JSON.parse(line), 0); } catch { /* not JSON */ } } }
    }
  }
  for (const l of c.links) {
    const t = parseTarget(l.href);
    if (!t || t.type !== 'post' || t.platform !== target.platform) continue;
    const key = `${t.platform}:${t.id}`;
    const existing = found.get(key);
    if (existing) { if (!existing.thumbnail && l.img) existing.thumbnail = l.img; continue; }
    if (target.type === 'profile') {
      add({ key, platform: t.platform, pageUrl: t.url, username: t.user ?? target.user ?? '', name: '', avatar: '', description: '',
        thumbnail: https(l.img), duration: 0, width: 0, height: 0, likes: 0, createdAt: 0, kind: t.url.includes('/photo/') ? 'photo' : 'video', files: [] });
    }
  }
  let items = [...found.values()];
  if (target.type === 'post') {
    items = items.filter((i) => i.key === `${target.platform}:${target.id}`);
    if (!items.length && https(c.ogVideo)) {
      items = [{ key: `${target.platform}:${target.id}`, platform: target.platform, pageUrl: target.url, username: target.user ?? '', name: '', avatar: '',
        description: '', thumbnail: '', duration: 0, width: 0, height: 0, likes: 0, createdAt: 0, kind: 'video', files: [{ index: 0, url: c.ogVideo!, kind: 'video', ext: 'mp4' }] }];
    }
  } else if (target.type === 'profile') {
    const user = target.user!.toLowerCase();
    const linked = new Set(c.links.map((l) => parseTarget(l.href)?.id));
    items = items.filter((i) => i.username.toLowerCase() === user || (!i.username && linked.has(i.key.split(':')[1])));
  }
  return items;
}
