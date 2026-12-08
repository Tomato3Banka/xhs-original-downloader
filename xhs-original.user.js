// ==UserScript==
// @name         小红书右键下载无水印原图
// @author       Tomato3
// @version      1.1.0
// @description  在笔记配图上右键，按标题、图序和作者保存原图。
// @match        https://www.xiaohongshu.com/*
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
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

  }

  function safeName(text) {
    return text.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 85);
  }

  let selected;
  window.addEventListener('contextmenu', e => {
    selected = null;
    if (e.shiftKey) return;
    const layers = document.elementsFromPoint(e.clientX, e.clientY);
    const img = layers.find(el => el.matches('img') && el.closest('.swiper-slide, .note-slider, .note-image-container'));
    const url = original(img?.currentSrc || img?.src);
    if (!url) return;
    const root = img.closest('.note-container, #noteContainer, .note-detail-mask') || document;
    const carousel = img.closest('.swiper-wrapper, .note-slider') || root;
    const slide = img.closest('.swiper-slide');
    const ids = [...new Set(Array.from(carousel.querySelectorAll('img'), el => original(el.currentSrc || el.src)).filter(Boolean))];
    const position = slide?.getAttribute('data-swiper-slide-index');
    const index = /^\d+$/.test(position ?? '') ? Number(position) + 1 : Math.max(1, ids.indexOf(url) + 1);
    const title = root.querySelector('#detail-title, .note-content .title')?.textContent?.trim() || document.title.replace(/\s*[-_｜|]\s*小红书.*$/, '') || '小红书笔记';
    const author = root.querySelector('.author-wrapper .username, .author-container .username, .author .username')?.textContent?.trim() || '未知作者';
    const stem = safeName(title) + '__' + index + '_' + safeName(author) + '_来自小红书网页版';
    selected = {url, stem};
  }, true);
  GM_registerMenuCommand('下载无水印原图', () => {
    if (!selected) return alert('请先在笔记配图上右键。');
    return download(selected.url, selected.stem);
  });

  function requestImage(url) {
    return new Promise((resolve, reject) => GM_xmlhttpRequest({
      method: 'GET', url, responseType: 'blob', timeout: 30000,
      onload: r => r.status === 200 ? resolve(r.response) : reject(Error('HTTP ' + r.status)),
      onerror: () => reject(Error('图片读取失败')),
      ontimeout: () => reject(Error('图片读取超时'))
    }));
  }

  async function download(url, stem) {
    const blob = await requestImage(url);
    const header = String.fromCharCode(...new Uint8Array(await blob.slice(0,32).arrayBuffer()));
    const ext = header.startsWith('\xff\xd8\xff') ? 'jpg' : header.startsWith('\x89PNG') ? 'png' :
      header.startsWith('RIFF') && header.slice(8,12) === 'WEBP' ? 'webp' :
      header.startsWith('GIF8') ? 'gif' : header.slice(4,8) === 'ftyp' && /avi[fs]/.test(header) ? 'avif' : '';
    if (!ext) throw Error('CDN 返回了无法识别的图片格式');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = stem + '.' + ext;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
})();
