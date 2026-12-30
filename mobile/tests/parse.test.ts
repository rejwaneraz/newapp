import * as fs from 'fs';
import * as path from 'path';
import { parseCapture, parseTarget, Capture } from '../src/extract/parse';

const opts = { quality: 'highest' as const, hevc: true };
const cap = (url: string, blobs: unknown[], links: Capture['links'] = []): Capture => ({ url, blobs: blobs.map((b) => (typeof b === 'string' ? b : JSON.stringify(b))), links });
const real = fs.readFileSync(path.join(__dirname, 'fixtures/tiktok-video.json'), 'utf8');
const realUrl = 'https://www.tiktok.com/@scout2015/video/6718335390845095173';

test('recognises URL shapes, including pasted share text', () => {
  expect(parseTarget('Check this https://vm.tiktok.com/ZM123/ !')?.type).toBe('short');
  expect(parseTarget('tiktok.com/@a.b')).toMatchObject({ type: 'profile', user: 'a.b' });
  expect(parseTarget('https://www.instagram.com/reel/Cabc_12-x/?igsh=1')).toMatchObject({ type: 'post', id: 'Cabc_12-x' });
  expect(parseTarget('https://www.instagram.com/explore/')?.type).toBe('other');
  expect(parseTarget('https://eviltiktok.com/@a')).toBeNull();
});

test('parses a real TikTok video page and picks the highest resolution', () => {
  const [item] = parseCapture(cap(realUrl, [real]), opts);
  expect(item).toMatchObject({ key: 'tiktok:6718335390845095173', username: 'scout2015', kind: 'video', width: 720, height: 1280 });
  expect(item.files).toHaveLength(1);
  const [h264] = parseCapture(cap(realUrl, [real]), { quality: 'h264', hevc: true });
  expect(h264.width).toBe(576);
  expect(parseCapture(cap(realUrl, [real]), { quality: 'highest', hevc: false })[0].width).toBe(576);
});

test('photo slideshow yields one file per image', () => {
  const blob = { itemStruct: { id: '7000000000000000001', author: { uniqueId: 'u' }, imagePost: { images: [1, 2, 3].map((i) => ({ imageURL: { urlList: [`https://x/${i}.jpg`] } })) } } };
  const [item] = parseCapture(cap('https://www.tiktok.com/@u/photo/7000000000000000001', [blob]), opts);
  expect(item.kind).toBe('slideshow');
  expect(item.files.map((f) => f.index)).toEqual([0, 1, 2]);
});

test('profile keeps only that creator and lists unresolved links', () => {
  const list = { itemList: [{ id: '7000000000000000002', author: { uniqueId: 'me' }, video: { playAddr: 'https://x/v' } }, { id: '7000000000000000003', author: { uniqueId: 'other' }, video: { playAddr: 'https://x/o' } }] };
  const items = parseCapture(cap('https://www.tiktok.com/@me', [list], [{ href: 'https://www.tiktok.com/@me/video/7000000000000000004' }]), opts);
  expect(items.map((i) => [i.key, i.files.length])).toEqual([['tiktok:7000000000000000002', 1], ['tiktok:7000000000000000004', 0]]);
});

test('instagram carousel, filtered to the requested post', () => {
  const post = { code: 'AAAAAAA', user: { username: 'n' }, carousel_media: [
    { image_versions2: { candidates: [{ url: 'https://i/s.jpg', width: 1, height: 1 }, { url: 'https://i/l.jpg', width: 9, height: 9 }] } },
    { video_versions: [{ url: 'https://i/v.mp4', width: 5, height: 5 }] }] };
  const other = { code: 'BBBBBBB', image_versions2: { candidates: [{ url: 'https://i/z.jpg' }] } };
  const items = parseCapture(cap('https://www.instagram.com/p/AAAAAAA/', ['for (;;);' + JSON.stringify({ post, other })]), opts);
  expect(items).toHaveLength(1);
  expect(items[0].files.map((f) => f.url)).toEqual(['https://i/l.jpg', 'https://i/v.mp4']);
});

test('never substitutes a cover picture for an unavailable video', () => {
  const v = { shortcode: 'CCCCCCC', is_video: true, display_url: 'https://i/cover.jpg' };
  expect(parseCapture(cap('https://www.instagram.com/reel/CCCCCCC/', [v]), opts)[0].files).toHaveLength(0);
});
