/* 后台服务：本地存储、图片代理、导出载荷。不上传任何文章正文。 */
'use strict';

var DEFAULT_SETTINGS = { imageWidth: 750, includeImages: true, maxImages: 12 };
var imageCache = new Map();
var MAX_IMAGE_BYTES = 2 * 1024 * 1024;

chrome.runtime.onInstalled.addListener(function () {
  chrome.storage.local.get({ settings: DEFAULT_SETTINGS }, function (data) {
    chrome.storage.local.set({ settings: Object.assign({}, DEFAULT_SETTINGS, data.settings || {}) });
  });
});

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || !message.type) return;
  var type = message.type;

  if (type === 'WT_GET_SETTINGS') {
    chrome.storage.local.get({ settings: DEFAULT_SETTINGS }, function (data) {
      sendResponse({ ok: true, data: Object.assign({}, DEFAULT_SETTINGS, data.settings || {}) });
    });
    return true;
  }

  if (type === 'WT_SAVE_SETTINGS') {
    chrome.storage.local.get({ settings: DEFAULT_SETTINGS }, function (data) {
      var next = Object.assign({}, DEFAULT_SETTINGS, data.settings || {}, message.patch || {});
      chrome.storage.local.set({ settings: next }, function () {
        sendResponse({ ok: true, data: next });
      });
    });
    return true;
  }

  if (type === 'WT_SAVE_ARTICLE') {
    saveArticle(message.article).then(function (article) {
      sendResponse({ ok: true, data: article });
    }).catch(fail(sendResponse));
    return true;
  }

  if (type === 'WT_LIST_ARTICLES') {
    chrome.storage.local.get({ articles: [] }, function (data) {
      sendResponse({ ok: true, data: data.articles || [] });
    });
    return true;
  }

  if (type === 'WT_DELETE_ARTICLE') {
    mutateArticles(function (list) {
      return list.filter(function (a) { return a.id !== message.id; });
    }).then(function () { sendResponse({ ok: true, data: true }); }).catch(fail(sendResponse));
    return true;
  }

  if (type === 'WT_CLEAR_ARTICLES') {
    chrome.storage.local.set({ articles: [] }, function () {
      sendResponse({ ok: true, data: true });
    });
    return true;
  }

  if (type === 'WT_SAVE_DRAFT') {
    var draft = message.draft || null;
    if (draft) draft = stripImages(draft);
    chrome.storage.local.set({ draft: draft }, function () {
      sendResponse({ ok: true, data: true });
    });
    return true;
  }

  if (type === 'WT_GET_DRAFT') {
    chrome.storage.local.get({ draft: null }, function (data) {
      sendResponse({ ok: true, data: data.draft });
    });
    return true;
  }

  if (type === 'WT_PREPARE_EXPORT') {
    var id = 'x_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    var payload = {
      id: id,
      mode: message.mode || 'long',
      article: stripImages(message.article || {}),
      extra: message.extra || {},
      createdAt: Date.now()
    };
    var key = 'export_' + id;
    var patch = {};
    patch[key] = payload;
    chrome.storage.local.set(patch, function () {
      cleanupExports(function () { sendResponse({ ok: true, data: { id: id } }); });
    });
    return true;
  }

  if (type === 'WT_GET_EXPORT') {
    chrome.storage.local.get('export_' + message.id, function (data) {
      var payload = data['export_' + message.id];
      if (!payload) {
        sendResponse({ ok: false, error: '导出数据已失效，请重新生成' });
      } else {
        sendResponse({ ok: true, data: payload });
      }
    });
    return true;
  }

  if (type === 'WT_FETCH_IMAGES') {
    fetchImages(Array.isArray(message.urls) ? message.urls : [], message.pageUrl || '').then(function (map) {
      sendResponse({ ok: true, data: map });
    }).catch(function (error) {
      sendResponse({ ok: true, data: {} }); // 图片失败不应阻断导出
    });
    return true;
  }
});

function stripImages(article) {
  if (!article) return article;
  var copy = JSON.parse(JSON.stringify(article));
  delete copy.resolvedImages;
  return copy;
}

function fail(sendResponse) {
  return function (error) {
    sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
  };
}

function saveArticle(article) {
  return new Promise(function (resolve, reject) {
    if (!article || !article.title) {
      reject(new Error('文章数据不完整'));
      return;
    }
    mutateArticles(function (list) {
      var normalized = stripImages(Object.assign({}, article));
      normalized.id = normalized.id || ('a_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8));
      normalized.savedAt = Date.now();
      list = list.filter(function (a) {
        return !(a.url && normalized.url && a.url === normalized.url && a.title === normalized.title);
      });
      list.unshift(normalized);
      return list.slice(0, 100);
    }).then(function () { resolve(article); }).catch(reject);
  });
}

function mutateArticles(fn) {
  return new Promise(function (resolve, reject) {
    chrome.storage.local.get({ articles: [] }, function (data) {
      try {
        var next = fn(data.articles || []);
        chrome.storage.local.set({ articles: next }, function () {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(next);
        });
      } catch (error) {
        reject(error);
      }
    });
  });
}

/* 只保留最近 12 份导出载荷，避免占用本地存储。 */
function cleanupExports(done) {
  chrome.storage.local.get(null, function (all) {
    var keys = Object.keys(all).filter(function (k) { return /^export_/.test(k); });
    if (keys.length <= 12) {
      done();
      return;
    }
    keys.sort(function (a, b) {
      return (all[a].createdAt || 0) - (all[b].createdAt || 0);
    });
    var stale = keys.slice(0, keys.length - 12);
    chrome.storage.local.remove(stale, done);
  });
}

function bytesToBase64(buffer) {
  var bytes = new Uint8Array(buffer);
  var chunk = 0x8000;
  var parts = [];
  for (var i = 0; i < bytes.length; i += chunk) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
  }
  return btoa(parts.join(''));
}

function imageReferer(pageUrl, imageUrl) {
  try {
    if (/mmbiz\.qpic\.cn|weixin\.qq\.com/i.test(imageUrl)) return 'https://mp.weixin.qq.com/';
    return new URL(pageUrl || imageUrl).origin + '/';
  } catch (error) {
    return '';
  }
}

function fetchOne(url, pageUrl) {
  if (/^data:image\//i.test(url)) return Promise.resolve(url);
  if (!/^https?:\/\//i.test(url)) return Promise.resolve('');
  if (imageCache.has(url)) return Promise.resolve(imageCache.get(url));

  var referer = imageReferer(pageUrl, url);
  var options = {
    credentials: 'omit',
    cache: 'force-cache',
    headers: referer ? { Referer: referer, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } : {}
  };

  function readImage(response) {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    var type = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
    if (type.indexOf('image/') !== 0) throw new Error('不是图片类型');
    return response.arrayBuffer().then(function (buffer) {
      if (buffer.byteLength > MAX_IMAGE_BYTES) throw new Error('图片过大');
      var dataUrl = 'data:' + type + ';base64,' + bytesToBase64(buffer);
      imageCache.set(url, dataUrl);
      return dataUrl;
    });
  }

  return fetch(url, options).then(readImage).catch(function () {
    var retry = Object.assign({}, options, { credentials: 'include', cache: 'no-store' });
    return fetch(url, retry).then(readImage).catch(function () { return ''; });
  });
}

function fetchImages(urls, pageUrl) {
  var tasks = urls.map(function (url) {
    return fetchOne(url, pageUrl).then(function (dataUrl) { return [url, dataUrl]; });
  });
  return Promise.all(tasks).then(function (pairs) {
    var map = {};
    pairs.forEach(function (pair) { map[pair[0]] = pair[1] || ''; });
    return map;
  });
}
