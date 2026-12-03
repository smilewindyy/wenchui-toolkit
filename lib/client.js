/* 弹窗 / 草稿页 / 导出页共用的浏览器端工具。无外部依赖。 */
(function (global) {
  'use strict';

  var DEFAULT_SETTINGS = {
    imageWidth: 750,
    includeImages: true,
    maxImages: 12
  };

  var settingsCache = null;

  function send(message) {
    return new Promise(function (resolve, reject) {
      if (!global.chrome || !chrome.runtime) {
        reject(new Error('请在 Edge 扩展页面中运行'));
        return;
      }
      chrome.runtime.sendMessage(message, function (response) {
        var err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message || '与后台通信失败'));
          return;
        }
        if (response && response.ok === false) {
          reject(new Error(response.error || '后台处理失败'));
          return;
        }
        resolve(response ? response.data : null);
      });
    });
  }

  function getSettings(force) {
    if (settingsCache && !force) return Promise.resolve(settingsCache);
    return send({ type: 'WT_GET_SETTINGS' }).then(function (saved) {
      settingsCache = Object.assign({}, DEFAULT_SETTINGS, saved || {});
      return settingsCache;
    }).catch(function () {
      settingsCache = Object.assign({}, DEFAULT_SETTINGS);
      return settingsCache;
    });
  }

  function saveSettings(patch) {
    return send({ type: 'WT_SAVE_SETTINGS', patch: patch }).then(function (saved) {
      settingsCache = Object.assign({}, DEFAULT_SETTINGS, saved || {});
      return settingsCache;
    });
  }

  function getActiveTab() {
    return new Promise(function (resolve, reject) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (!tabs || !tabs.length) {
          reject(new Error('没有找到当前标签页'));
          return;
        }
        resolve(tabs[0]);
      });
    });
  }

  function extractFromTab(tabId) {
    return new Promise(function (resolve, reject) {
      chrome.tabs.sendMessage(tabId, { type: 'WT_EXTRACT' }, function (response) {
        var err = chrome.runtime.lastError;
        if (err) {
          reject(new Error('此页面不支持采集（浏览器内部页或扩展商店页无法读取）'));
          return;
        }
        if (!response || response.ok === false) {
          reject(new Error((response && response.error) || '未能从当前页面提取到文章'));
          return;
        }
        resolve(normalize(response.data));
      });
    });
  }

  function normalize(article) {
    var a = Object.assign({
      title: '未命名文章',
      author: '',
      source: '',
      url: '',
      cover: '',
      publishedAt: '',
      siteName: '',
      blocks: [],
      style: {}
    }, article || {});
    a.blocks = Array.isArray(a.blocks) ? a.blocks.filter(function (b) {
      return b && b.type && (b.text || b.src || (b.items && b.items.length));
    }) : [];
    a.id = a.id || ('a_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8));
    a.extractedAt = a.extractedAt || new Date().toISOString();
    a.wordCount = countWords(a);
    return a;
  }

  function textOf(article) {
    if (!article || !Array.isArray(article.blocks)) return '';
    return article.blocks.map(function (b) {
      if (b.type === 'list' && Array.isArray(b.items)) {
        return b.items.map(function (i) { return i.text || ''; }).join('\n');
      }
      return b.text || '';
    }).filter(Boolean).join('\n');
  }

  function countWords(article) {
    var text = textOf(article).replace(/\s/g, '');
    return Array.from(text).length;
  }

  function collectImageUrls(article, settings) {
    var urls = [];
    if (!settings || settings.includeImages !== false) {
      (article.blocks || []).forEach(function (b) {
        if (b.type === 'image' && b.src && urls.indexOf(b.src) === -1) urls.push(b.src);
      });
      if (article.cover && /^https?:/i.test(article.cover) && urls.indexOf(article.cover) === -1) {
        urls.push(article.cover);
      }
    }
    var limit = (settings && settings.maxImages) || 20;
    return urls.slice(0, limit);
  }

  /* 把正文图片换成可离线嵌入的 dataURL；失败的保留原链接，不影响导出。 */
  function resolveImages(article, settings) {
    settings = settings || DEFAULT_SETTINGS;
    var urls = collectImageUrls(article, settings);
    if (!urls.length) {
      var copy0 = JSON.parse(JSON.stringify(article));
      copy0.resolvedImages = {};
      return Promise.resolve(copy0);
    }
    return send({ type: 'WT_FETCH_IMAGES', urls: urls, pageUrl: article.url || '' }).then(function (map) {
      var copy = JSON.parse(JSON.stringify(article));
      copy.resolvedImages = map || {};
      return copy;
    }).catch(function () {
      var copy = JSON.parse(JSON.stringify(article));
      copy.resolvedImages = {};
      return copy;
    });
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  function downloadDataUrl(dataUrl, filename) {
    var a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /* 图片 dataURL 只在内存中传递，绝不写入本地存储。 */
  function stripImages(article) {
    var copy = JSON.parse(JSON.stringify(article || {}));
    delete copy.resolvedImages;
    return copy;
  }

  function openExport(mode, article, extra) {
    return send({
      type: 'WT_PREPARE_EXPORT',
      mode: mode,
      article: stripImages(article),
      extra: extra || {}
    }).then(function (result) {
      var url = chrome.runtime.getURL('export/export.html?mode=' + encodeURIComponent(mode) + '&id=' + encodeURIComponent(result.id));
      return new Promise(function (resolve) {
        chrome.tabs.create({ url: url }, function () { resolve(result); });
      });
    });
  }

  function safeFilename(name) {
    return String(name || '文章').replace(/[\\/:*?"<>|\r\n\t]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || '文章';
  }

  global.WTClient = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    send: send,
    getSettings: getSettings,
    saveSettings: saveSettings,
    getActiveTab: getActiveTab,
    extractFromTab: extractFromTab,
    normalize: normalize,
    textOf: textOf,
    countWords: countWords,
    resolveImages: resolveImages,
    stripImages: stripImages,
    downloadBlob: downloadBlob,
    downloadDataUrl: downloadDataUrl,
    openExport: openExport,
    safeFilename: safeFilename
  };
})(window);
