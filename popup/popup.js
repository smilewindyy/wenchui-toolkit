/* 弹窗交互：正文采集 / 多文合稿 / 长图 / 样式 / 封面 / 分段图 / Word / PDF / 偏好 */
(function () {
  'use strict';

  var $ = function (selector) { return document.querySelector(selector); };
  var cache = {};
  var settings = null;
  var count = 0;
  var toastTimer = null;

  function toast(message) {
    var el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  function setStatus(text, state, title) {
    $('#statusText').textContent = text;
    $('#statusTitle').textContent = title || '';
    $('#statusDot').className = 'dot' + (state ? ' ' + state : '');
  }

  function updateCount() {
    $('#countPill').textContent = '已采集 ' + count + ' 篇';
  }

  async function getArticle() {
    var tab = await WTClient.getActiveTab();
    if (!/^https?:\/\//i.test(tab.url || '')) {
      throw new Error('当前页面不支持采集，请打开网页或微信公众号文章');
    }
    if (cache[tab.url]) return cache[tab.url];
    var article;
    try {
      article = await WTClient.extractFromTab(tab.id);
    } catch (error) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content/content.js']
      });
      article = await WTClient.extractFromTab(tab.id);
    }
    cache[tab.url] = article;
    return article;
  }

  async function articleWithImages() {
    var article = await getArticle();
    return WTClient.resolveImages(article, settings);
  }

  function busy(button, work) {
    var old = button.textContent;
    button.disabled = true;
    button.style.opacity = '.55';
    return work().then(function (result) {
      button.disabled = false;
      button.style.opacity = '';
      button.textContent = old;
      return result;
    }).catch(function (error) {
      button.disabled = false;
      button.style.opacity = '';
      button.textContent = old;
      toast(error && error.message ? error.message : String(error));
      throw error;
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      var area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = document.execCommand('copy');
      area.remove();
      return ok;
    }
  }

  var actions = {
    collect: async function (button) {
      await busy(button, async function () {
        var article = await getArticle();
        await WTClient.send({ type: 'WT_SAVE_ARTICLE', article: article });
        count += 1;
        updateCount();
        toast('已采集《' + article.title.slice(0, 18) + '》· ' + article.wordCount + ' 字');
      });
    },

    merge: function () {
      chrome.tabs.create({ url: chrome.runtime.getURL('draft/draft.html') });
      toast('已打开合成长文工作台');
    },

    long: async function (button) {
      await busy(button, async function () {
        var article = await getArticle();
        await WTClient.openExport('long', article, { width: settings.imageWidth });
        toast('长图排版页已打开');
      });
    },

    style: async function (button) {
      await busy(button, async function () {
        var article = await getArticle();
        var style = article.style || {};
        var css = style.css || '/* 未读取到正文样式 */';
        await copyText(css);
        setStatus('样式已复制到剪贴板', 'ok',
          (style.fontFamily || '默认字体') + ' · ' + (style.fontSize || '?') + 'px · 行高 '
          + (style.lineHeight || '?') + ' · ' + (style.color || '默认色'));
        toast('正文样式 CSS 已复制');
      });
    },

    cover: async function (button) {
      await busy(button, async function () {
        var article = await getArticle();
        if (!article.cover) throw new Error('没有找到封面图，可试试「长图生成」');
        await WTClient.openExport('cover', article, {});
        toast('封面预览已打开');
      });
    },

    segment: async function (button) {
      await busy(button, async function () {
        var article = await getArticle();
        await WTClient.openExport('segment', article, { width: settings.imageWidth });
        toast('分段图片页已打开');
      });
    },

    word: async function (button) {
      await busy(button, async function () {
        var article = await articleWithImages();
        var blob = await WTDocx.build(article);
        WTClient.downloadBlob(blob, WTClient.safeFilename(article.title) + '.docx');
        toast('Word 已导出到下载文件夹');
      });
    },

    pdf: async function (button) {
      await busy(button, async function () {
        var article = await getArticle();
        await WTClient.openExport('pdf', article, {});
        toast('在预览页点击「打印 / 另存为 PDF」');
      });
    },

    settings: function () {
      var panel = $('#settingsPanel');
      panel.hidden = !panel.hidden;
    }
  };

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-action]');
    if (!button) return;
    var action = actions[button.dataset.action];
    if (!action) return;
    Promise.resolve(action(button)).catch(function () { /* busy() 已提示 */ });
  });

  $('#saveSettings').addEventListener('click', async function () {
    settings = await WTClient.saveSettings({
      imageWidth: parseInt($('#imageWidth').value, 10) || 750,
      includeImages: $('#includeImages').checked
    });
    $('#settingsPanel').hidden = true;
    toast('偏好已保存');
  });

  async function init() {
    settings = await WTClient.getSettings();
    $('#imageWidth').value = String(settings.imageWidth);
    $('#includeImages').checked = settings.includeImages !== false;

    var list = await WTClient.send({ type: 'WT_LIST_ARTICLES' });
    count = (list || []).length;
    updateCount();

    try {
      var article = await getArticle();
      cache[article.url] = article;
      $('#pageBadge').textContent = article.wordCount > 120 ? '已识别正文' : '正文较短';
      $('#pageBadge').className = 'badge ok';
      var imageCount = article.blocks.filter(function (b) { return b.type === 'image'; }).length;
      setStatus('已读取当前页面，可直接使用工具', 'ok',
        article.title + ' · ' + article.wordCount + ' 字 · ' + article.blocks.length + ' 个内容块 · 图片 ' + imageCount);
    } catch (error) {
      $('#pageBadge').textContent = '暂不可用';
      setStatus(error.message || '读取页面失败', 'warn', '打开一篇文章后刷新插件即可重试');
    }
  }

  init();
})();
