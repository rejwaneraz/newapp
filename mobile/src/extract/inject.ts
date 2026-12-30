/** Installed before page scripts: remembers media JSON the page itself downloads. */
export const HOOK = `(function(){
  if (window.__grab) return; window.__grab = [];
  var keep = function(t){ try { if (typeof t === 'string' && t.length < 4000000 && /"(itemList|itemStruct|video_versions|image_versions2|carousel_media|edge_sidecar_to_children)"/.test(t)) { window.__grab.push(t); if (window.__grab.length > 40) window.__grab.shift(); } } catch(e){} };
  var f = window.fetch;
  if (f) window.fetch = function(){ return f.apply(this, arguments).then(function(r){ try { r.clone().text().then(keep).catch(function(){}); } catch(e){} return r; }); };
  var s = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function(){ this.addEventListener('load', function(){ try { if (this.responseType === '' || this.responseType === 'text') keep(this.responseText); } catch(e){} }); return s.apply(this, arguments); };
})(); true;`;

export const collect = (tag: string) => `(function(){
  try {
    var blobs = [];
    document.querySelectorAll('script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE, script[type="application/json"]').forEach(function(s){
      var t = s.textContent || '';
      if (/"(itemStruct|itemList|ItemModule|video_versions|image_versions2|carousel_media|edge_sidecar_to_children)"/.test(t)) blobs.push(t);
    });
    var links = [];
    document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"], a[href*="/p/"], a[href*="/reel/"]').forEach(function(a){
      var img = a.querySelector('img'); links.push({ href: a.href, img: img ? img.src : undefined });
    });
    var og = document.querySelector('meta[property="og:video"], meta[property="og:video:secure_url"]');
    var text = (document.body && document.body.innerText || '').slice(0, 4000);
    var blocked = /captcha|verify to continue|drag the slider/i.test(text) ? 'verification' :
      /(this account is private)/i.test(text) ? 'private' :
      /(video currently unavailable|couldn't find this account|sorry, this page isn't available|post isn't available)/i.test(text) ? 'unavailable' :
      /\\/accounts\\/login/.test(location.pathname) ? 'login' : undefined;
    window.ReactNativeWebView.postMessage(JSON.stringify({ tag: ${JSON.stringify(tag)}, url: location.href, blobs: blobs.concat(window.__grab || []), links: links, ogVideo: og ? og.content : undefined, blocked: blocked }));
  } catch (e) { window.ReactNativeWebView.postMessage(JSON.stringify({ tag: ${JSON.stringify(tag)}, url: location.href, blobs: [], links: [] })); }
})(); true;`;

export const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
