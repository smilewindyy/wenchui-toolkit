/* 合成长文工作台：多篇采集文章 → 带目录的长文 → 编辑 → 四种导出。 */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var editor = $('#editor');
  var articles = [];
  var settings = null;
  var current = null;
  var toastTimer = null;

  var CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

  function cnNumber(n) {
    if (n <= 10) return CN[n];
    if (n < 20) return '十' + CN[n - 10];
    return String(n);
  }

  function toast(message) {
    var el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3000);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var SAFE_INLINE_PROPS = ['color', 'background-color', 'font-size', 'font-weight',
    'font-style', 'font-family', 'text-decoration', 'letter-spacing'];

  function safeInlineStyle(value) {
    return String(value || '').split(';').map(function (part) { return part.trim(); })
      .filter(function (decl) {
        if (!decl || /url\(|expression|javascript:|@import/i.test(decl)) return false;
        return SAFE_INLINE_PROPS.indexOf(decl.split(':')[0].trim().toLowerCase()) !== -1;
      }).join(';');
  }

  function blockStyleCss(style) {
    if (!style) return '';
    var parts = [];
    if (style.color) parts.push('color:' + style.color);
    if (style.background) parts.push('background-color:' + style.background);
    if (style.fontSize) parts.push('font-size:' + style.fontSize + 'px');
    if (style.fontWeight) parts.push('font-weight:' + style.fontWeight);
    if (style.fontStyle && style.fontStyle !== 'normal') parts.push('font-style:' + style.fontStyle);
    if (style.fontFamily) parts.push('font-family:' + style.fontFamily);
    if (style.borderLeftColor) parts.push('border-left:3px solid ' + style.borderLeftColor + ';padding-left:12px');
    return parts.length ? ' style="' + esc(parts.join(';')) + '"' : '';
  }

  function safeInline(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    var nodes = Array.prototype.slice.call(tpl.content.querySelectorAll('*')).reverse();
    nodes.forEach(function (el) {
      var tag = el.tagName.toLowerCase();
      if (['script', 'style', 'iframe', 'object', 'img'].indexOf(tag) !== -1) { el.remove(); return; }
      if (['b', 'strong', 'i', 'em', 'u', 's', 'small', 'code', 'br', 'a', 'span'].indexOf(tag) === -1) {
        while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
        el.remove();
        return;
      }
      var safeStyle = safeInlineStyle(el.getAttribute('style'));
      Array.prototype.slice.call(el.attributes).forEach(function (attr) {
        var keep = tag === 'a' && attr.name === 'href' && /^(https?:|mailto:|#)/i.test(attr.value);
        if (!keep) el.removeAttribute(attr.name);
      });
      if (safeStyle) el.setAttribute('style', safeStyle);
    });
    return tpl.innerHTML;
  }

  function renderList() {
    var list = $('#articleList');
    list.innerHTML = '';
    $('#libCount').textContent = articles.length + ' 篇';
    if (!articles.length) {
      list.innerHTML = '<div class="empty">采集库还是空的。<br>回到网页，点击插件里的「正文采集」。<br>可连续采集多篇文章后在此合稿。</div>';
      return;
    }
    articles.forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'article-item';
      var checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.dataset.id = a.id;

      var body = document.createElement('div');
      body.className = 'item-body';
      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = a.title || '未命名文章';
      title.title = title.textContent;
      var meta = document.createElement('div');
      meta.className = 'item-meta';
      meta.textContent = (a.wordCount || WTClient.countWords(a)) + ' 字 · ' + (a.blocks || []).length + ' 个内容块';
      body.appendChild(title);
      body.appendChild(meta);

      var del = document.createElement('button');
      del.className = 'item-delete';
      del.textContent = '×';
      del.title = '从采集库移除';
      del.addEventListener('click', async function (event) {
        event.stopPropagation();
        await WTClient.send({ type: 'WT_DELETE_ARTICLE', id: a.id });
        articles = articles.filter(function (x) { return x.id !== a.id; });
        renderList();
        toast('已从采集库移除');
      });

      row.appendChild(checkbox);
      row.appendChild(body);
      row.appendChild(del);
      list.appendChild(row);
    });
  }

  function blocksToHtml(article) {
    var resolved = article.resolvedImages || {};
    return (article.blocks || []).map(function (b) {
      var inline = safeInline(b.html) || esc(b.text || '');
      var styleAttr = blockStyleCss(b.style);
      if (b.type === 'heading') {
        var level = Math.min(3, Math.max(1, parseInt(b.level, 10) || 2));
        return '<h' + level + styleAttr + '>' + inline + '</h' + level + '>';
      }
      if (b.type === 'quote') return '<blockquote' + styleAttr + '>' + inline + '</blockquote>';
      if (b.type === 'list') {
        var tag = b.ordered ? 'ol' : 'ul';
        return '<' + tag + '>' + (b.items || []).map(function (item) {
          return '<li>' + (safeInline(item.html) || esc(item.text || '')) + '</li>';
        }).join('') + '</' + tag + '>';
      }
      if (b.type === 'code') return '<pre' + styleAttr + '>' + esc(b.text || '') + '</pre>';
      if (b.type === 'image') {
        var src = resolved[b.src] || b.src;
        return '<div class="img-wrap"><img data-src="' + esc(b.src) + '" src="' + esc(src) + '" alt="' + esc(b.alt || '') + '"></div>';
      }
      return '<p' + styleAttr + '>' + inline + '</p>';
    }).join('');
  }

  function styleFromElement(el) {
    var css = safeInlineStyle(el.getAttribute('style'));
    var map = {
      color: 'color', 'background-color': 'background', 'font-size': 'fontSize',
      'font-weight': 'fontWeight', 'font-style': 'fontStyle', 'font-family': 'fontFamily'
    };
    var out = {};
    css.split(';').forEach(function (decl) {
      if (!decl) return;
      var parts = decl.split(':');
      var key = map[parts[0].trim().toLowerCase()];
      if (key && parts[1]) out[key] = parts.slice(1).join(':').trim();
    });
    return Object.keys(out).length ? out : undefined;
  }

  function parseEditor() {
    var blocks = [];
    Array.prototype.forEach.call(editor.children, function (el) {
      var tag = el.tagName.toLowerCase();
      var text = (el.textContent || '').trim();
      if (el.dataset && el.dataset.placeholder) return;
      if (/^h[1-6]$/.test(tag)) {
        blocks.push({ type: 'heading', level: parseInt(tag.charAt(1), 10), text: text, html: el.innerHTML, style: styleFromElement(el) });
      } else if (tag === 'blockquote') {
        blocks.push({ type: 'quote', text: text, html: el.innerHTML, style: styleFromElement(el) });
      } else if (tag === 'ul' || tag === 'ol') {
        var items = [];
        Array.prototype.forEach.call(el.children, function (li) {
          if ((li.textContent || '').trim()) items.push({ text: li.textContent.trim(), html: li.innerHTML });
        });
        if (items.length) blocks.push({ type: 'list', ordered: tag === 'ol', items: items, text: items.map(function (i) { return i.text; }).join('\n') });
      } else if (tag === 'pre') {
        blocks.push({ type: 'code', text: el.textContent || '', html: '', style: styleFromElement(el) });
      } else if (tag === 'img') {
        blocks.push({ type: 'image', src: el.dataset.src || el.src, alt: el.alt || '', text: el.alt || '[图片]' });
      } else if (el.querySelector('img')) {
        Array.prototype.forEach.call(el.querySelectorAll('img'), function (img) {
          blocks.push({ type: 'image', src: img.dataset.src || img.src, alt: img.alt || '', text: img.alt || '[图片]' });
        });
      } else if (text) {
        blocks.push({ type: 'paragraph', text: text, html: el.innerHTML, style: styleFromElement(el) });
      }
    });
    var base = current || { title: '未命名长文' };
    return WTClient.normalize(Object.assign({}, base, {
      title: $('#draftTitle').value.trim() || '未命名长文',
      blocks: blocks
    }));
  }

  function updateCount() {
    $('#wordCount').textContent = WTClient.countWords(parseEditor()) + ' 字';
  }

  function renderEditor(article) {
    current = WTClient.normalize(article);
    $('#draftTitle').value = current.title || '';
    editor.innerHTML = blocksToHtml(current) || '<p data-placeholder="1">还没有内容。勾选左侧文章并点击「多文合稿」。</p>';
    updateCount();
  }

  async function mergeSelected() {
    var checked = Array.prototype.slice.call(document.querySelectorAll('.article-item input:checked'))
      .map(function (input) { return input.dataset.id; });
    var selected = articles.filter(function (a) { return checked.indexOf(a.id) !== -1; });
    if (!selected.length) {
      toast('请先勾选至少一篇文章');
      return;
    }

    var blocks = [];
    blocks.push({ type: 'heading', level: 2, text: '目录', html: '目录' });
    blocks.push({
      type: 'list', ordered: true,
      items: selected.map(function (a) { return { text: a.title || '未命名文章', html: '' }; }),
      text: selected.map(function (a) { return a.title || ''; }).join('\n')
    });

    selected.forEach(function (a, index) {
      blocks.push({
        type: 'heading', level: 1,
        text: cnNumber(index + 1) + '、' + (a.title || '未命名文章'),
        html: cnNumber(index + 1) + '、' + esc(a.title || '未命名文章')
      });
      var meta = [];
      if (a.source) meta.push('来源：' + a.source);
      if (a.author) meta.push('作者：' + a.author);
      if (a.url) meta.push('原文：' + a.url);
      if (meta.length) blocks.push({ type: 'paragraph', text: meta.join(' · '), html: '' });
      (a.blocks || []).forEach(function (b) { blocks.push(JSON.parse(JSON.stringify(b))); });
      blocks.push({ type: 'paragraph', text: '（本篇完）', html: '' });
    });

    var merged = {
      title: '合集：' + (selected[0].title || '未命名文章') + (selected.length > 1 ? ' 等 ' + selected.length + ' 篇' : ''),
      author: '文萃图文工具箱',
      source: '本地合成',
      url: location.href,
      blocks: blocks,
      resolvedImages: {}
    };
    selected.forEach(function (a) {
      Object.assign(merged.resolvedImages, a.resolvedImages || {});
    });
    merged = await WTClient.resolveImages(merged, settings);
    renderEditor(merged);
    await WTClient.send({ type: 'WT_SAVE_DRAFT', draft: WTClient.stripImages(merged) });
    toast('已合成 ' + selected.length + ' 篇，共 ' + merged.wordCount + ' 字');
  }

  async function exportArticle(mode) {
    var article = parseEditor();
    article = await WTClient.resolveImages(article, settings);
    await WTClient.send({ type: 'WT_SAVE_DRAFT', draft: WTClient.stripImages(article) });
    if (mode === 'word') {
      var blob = await WTDocx.build(article);
      WTClient.downloadBlob(blob, WTClient.safeFilename(article.title) + '.docx');
      toast('Word 已导出到下载文件夹');
      return;
    }
    await WTClient.openExport(mode, article, { width: settings.imageWidth });
    toast(mode === 'pdf' ? '在预览页点击打印 / 另存为 PDF' : '预览页已打开');
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      var area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      var ok = document.execCommand('copy');
      area.remove();
      return ok;
    }
  }

  $('#mergeBtn').addEventListener('click', function () {
    mergeSelected().catch(function (e) { toast(e.message || String(e)); });
  });

  $('#selectAll').addEventListener('click', function () {
    var boxes = document.querySelectorAll('.article-item input[type="checkbox"]');
    var allChecked = boxes.length && Array.prototype.every.call(boxes, function (b) { return b.checked; });
    Array.prototype.forEach.call(boxes, function (b) { b.checked = !allChecked; });
  });

  $('#clearBtn').addEventListener('click', async function () {
    if (!window.confirm('确定清空本地采集库吗？此操作不可撤销。')) return;
    await WTClient.send({ type: 'WT_CLEAR_ARTICLES' });
    articles = [];
    renderList();
    toast('采集库已清空');
  });

  editor.addEventListener('input', updateCount);

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-action]');
    if (!button) return;
    var action = button.dataset.action;
    var work;
    if (action === 'save') {
      work = (async function () {
        var article = parseEditor();
        await WTClient.send({ type: 'WT_SAVE_DRAFT', draft: WTClient.stripImages(article) });
        toast('草稿已保存到本机');
      })();
    } else if (action === 'copy') {
      work = copyText(WTClient.textOf(parseEditor())).then(function () { toast('纯文本已复制'); });
    } else if (['word', 'pdf', 'long', 'segment'].indexOf(action) !== -1) {
      work = exportArticle(action);
    } else {
      return;
    }
    Promise.resolve(work).catch(function (e) { toast(e.message || String(e)); });
  });

  async function init() {
    settings = await WTClient.getSettings();
    articles = await WTClient.send({ type: 'WT_LIST_ARTICLES' });
    articles = articles || [];
    renderList();

    var draft = await WTClient.send({ type: 'WT_GET_DRAFT' });
    if (draft) {
      renderEditor(draft);
      toast('已恢复上次保存的草稿');
    } else {
      $('#draftTitle').value = '';
      $('#wordCount').textContent = '0 字';
    }
  }

  init().catch(function (e) { toast(e.message || String(e)); });
})();
