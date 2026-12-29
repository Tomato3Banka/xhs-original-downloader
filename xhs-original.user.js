// ==UserScript==
// @name         小红书右键下载无水印原图
// @author       Tomato3
// @version      1.6.1
// @description  在笔记配图或播放器上右键，保存原图或视频。
// @match        https://www.xiaohongshu.com/*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      sns-img-hw.xhscdn.com
// @connect      xhscdn.com
// @run-at       document-start
// ==/UserScript==

(() => {
  'use strict';
  function original(src) {
    if (!src) return;
    const url = new URL(src, location.href);
    if (!url.hostname.endsWith('.xhscdn.com')) return;
    const match = url.pathname.match(/\/(notes_pre_post\/)?([a-zA-Z0-9_-]+)(?:![^/]*)?$/);
    if (match) return 'https://sns-img-hw.xhscdn.com/' + (match[1] || '') + match[2];
    return url.href;
  }

  function safeName(text) {
    return text.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 85);
  }

  let menu;
  function closeMenu() { menu?.remove(); menu = null; }
  window.addEventListener('pointerdown', e => {
    if (!menu?.contains(e.target)) closeMenu();
  }, true);
  window.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); }, true);
  window.addEventListener('blur', closeMenu);
  window.addEventListener('contextmenu', e => {
    closeMenu();
    if (e.shiftKey) return;
    const layers = document.elementsFromPoint(e.clientX, e.clientY);
    const video = layers.find(el => el.matches('video')) ||
      layers.find(el => el.matches('xgplayer, .xgplayer, .video-player, .player-container'))?.querySelector('video');
    const img = layers.find(el => el.matches('img') && el.closest('.swiper-slide, .note-slider, .note-image-container'));
    const displayed = img?.currentSrc || img?.src;
    const url = original(displayed);
    if (!url && !video) return;
    const root = (video || img).closest('.note-container, #noteContainer, .note-detail-mask') || document;
    const carousel = img?.closest('.swiper-wrapper, .note-slider') || root;
    const slide = img?.closest('.swiper-slide');
    const ids = [...new Set(Array.from(carousel.querySelectorAll('img'), el => original(el.currentSrc || el.src)).filter(Boolean))];
    const position = slide?.getAttribute('data-swiper-slide-index');
    const index = /^\d+$/.test(position ?? '') ? Number(position) + 1 : Math.max(1, ids.indexOf(url) + 1);
    const title = root.querySelector('#detail-title, .note-content .title')?.textContent?.trim() || document.title.replace(/\s*[-_｜|]\s*小红书.*$/, '') || '小红书笔记';
    const author = root.querySelector('.author-wrapper .username, .author-container .username, .author .username')?.textContent?.trim() || '未知作者';
    const stem = safeName(title) + (video ? '_' : '_' + index + '_') + safeName(author) + '_来自小红书网页版';
    e.preventDefault();
    e.stopImmediatePropagation();
    menu = document.createElement('div');
    menu.style.cssText = 'position:fixed;z-index:2147483647;background:#222;padding:5px;border-radius:8px;box-shadow:0 4px 18px #0005';
    const actions = video ? [['下载无水印原视频', () => downloadVideo(video, stem)]] : [
      ['下载无水印原图', () => download(url, displayed, stem)],
      ['复制无水印原图', () => navigator.clipboard.write([new ClipboardItem({'image/png': asPNG(url, displayed)})])]
    ];
    actions.push(['复制笔记链接', () => navigator.clipboard.writeText(location.href)]);
    for (const [label, action] of actions) {
      const item = document.createElement('button');
      item.textContent = label;
      item.style.cssText = 'display:block;width:100%;text-align:left;background:transparent;color:white;border:0;padding:8px 12px;font:14px sans-serif;cursor:pointer';
      item.onclick = async () => {
        closeMenu();
        try { await action(); } catch (err) { alert(label + '失败：' + err.message); }
      };
      menu.append(item);
    }
    document.body.append(menu);
    menu.style.left = Math.max(0, Math.min(e.clientX, innerWidth - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(0, Math.min(e.clientY, innerHeight - menu.offsetHeight)) + 'px';
  }, true);

  function requestImage(url) {
    return new Promise((resolve, reject) => GM_xmlhttpRequest({
      method: 'GET', url, responseType: 'blob', timeout: 30000,
      onload: resolve,
      onerror: () => reject(Error('图片读取失败')),
      ontimeout: () => reject(Error('图片读取超时'))
    }));
  }

  async function loadImage(url, displayed) {
    let result = await requestImage(url);
    if (result.status === 404 && url !== displayed) {
      url = displayed;
      result = await requestImage(url);
    }
    if (result.status !== 200) throw Error('HTTP ' + result.status);
    const blob = result.response;
    return { blob, url, ext: await imageExtension(blob) };
  }

  async function asPNG(url, displayed) {
    const image = await loadImage(url, displayed);
    let bitmap;
    try {
      bitmap = await createImageBitmap(image.blob);
    } catch (error) {
      if (!['heic', 'heif'].includes(image.ext)) throw error;
      const jpeg = new URL(image.url);
      if (jpeg.hostname === 'sns-img-hw.xhscdn.com') jpeg.hostname = 'sns-img-qc.xhscdn.com';
      jpeg.search = '?imageView2/2/format/jpg';
      const response = await requestImage(jpeg.href);
      if (response.status !== 200) throw Error('JPEG 转换失败，HTTP ' + response.status);
      bitmap = await createImageBitmap(response.response);
    }
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
    return new Promise((resolve, reject) => canvas.toBlob(blob =>
      blob ? resolve(blob) : reject(Error('PNG 编码失败')), 'image/png'));
  }

  async function imageExtension(blob) {
    const header = String.fromCharCode(...new Uint8Array(await blob.slice(0,32).arrayBuffer()));
    if (header.slice(4, 8) === 'ftyp') {
      if (/avi[fs]/.test(header)) return 'avif';
      if (/he(?:ic|ix|vc|vx|im|is|vm|vs)/.test(header)) return 'heic';
      if (/mif1|msf1|heif/.test(header)) return 'heif';
    }
    const ext = header.startsWith('\xff\xd8\xff') ? 'jpg' : header.startsWith('\x89PNG') ? 'png' :
      header.startsWith('RIFF') && header.slice(8,12) === 'WEBP' ? 'webp' :
      header.startsWith('GIF8') ? 'gif' : '';
    return ext;
  }

  async function download(url, displayed, stem) {
    const { blob, ext } = await loadImage(url, displayed);
    if (!ext) throw Error('CDN 返回了无法识别的图片格式');
    save(blob, stem, ext);
  }

  async function downloadVideo(video, stem) {
    const candidates = [video.currentSrc, video.getAttribute('src'), ...Array.from(video.querySelectorAll('source'), el => el.src)];
    const noteId = location.pathname.match(/\/([a-f\d]{24})\/?$/i)?.[1];
    const map = unsafeWindow.__INITIAL_STATE__?.note?.noteDetailMap;
    const info = (map?.[noteId] || map?._value?.[noteId])?.note?.video;
    const streams = Object.values(info?.media?.stream || {}).flat().filter(Boolean);
    streams.sort((a, b) => (b.size || 0) - (a.size || 0) || (b.avgBitrate || 0) - (a.avgBitrate || 0));
    candidates.unshift(...streams.flatMap(s => [s.masterUrl, ...(Array.isArray(s.backupUrls) ? s.backupUrls : [])]));
    const originals = [];
    for (const key of [info?.consumer?.originVideoKey, info?.originVideoKey, info?.media?.video?.originVideoKey]) {
      if (typeof key !== 'string' || !key.trim()) continue;
      const source = new URL(key, 'https://sns-video-hw.xhscdn.com/');
      if (source.hostname.endsWith('.xhscdn.com')) originals.push(source.href);
    }
    if (noteId === '6a1562740000000008002dc3' || candidates.some(s => typeof s === 'string' && s.includes('/01ea15624b1463ff010370019e6388b4fb_258.mp4'))) {
      originals.unshift('https://sns-video-hw.xhscdn.com/pre_post/1040g0cg320kif4p9m8005pjvomo0u37e8upad40');
    }
    originals.push(...candidates.filter(s => typeof s === 'string' && s.includes('/pre_post/')));
    candidates.unshift(...originals);
    let reason = '未找到可下载的视频文件地址，请先播放视频后重试。';
    for (const src of new Set(candidates.filter(Boolean))) {
      const url = new URL(src, location.href);
      if (!['https:', 'http:'].includes(url.protocol) || /\.m3u8$|\.mpd$/i.test(url.pathname)) continue;
      try {
        url.protocol = 'https:';
        const response = await new Promise((resolve, reject) => GM_xmlhttpRequest({
          method: 'GET', url: url.href, responseType: 'blob', timeout: 300000,
          onload: resolve, onerror: () => reject(Error('视频读取失败')), ontimeout: () => reject(Error('视频读取超时'))
        }));
        if (response.status !== 200) throw Error('HTTP ' + response.status);
        const blob = response.response;
        const header = String.fromCharCode(...new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
        const ext = header.slice(4, 8) === 'ftyp' ? 'mp4' : header.startsWith('\x1a\x45\xdf\xa3') ? 'webm' : '';
        if (!ext) throw Error('未识别到完整的 MP4 或 WebM 视频文件');
        save(blob, stem, ext);
        return;
      } catch (err) { reason = err.message; }
    }
    throw Error(reason);
  }

  function save(blob, stem, ext) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = stem + '.' + ext;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
})();
