/* 文章解析内容脚本：只读取页面 DOM，不修改页面。 */
(function () {
  'use strict';

  if (window.__wtArticleExtractorReady) return;
  window.__wtArticleExtractorReady = true;

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'WT_EXTRACT') return;
    try {
      var article = extractArticle();
      if (!article.blocks.length && !article.title) {
        sendResponse({ ok: false, error: '当前页面没有可采集的正文' });
      } else {
        sendResponse({ ok: true, data: article });
      }
    } catch (error) {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    }
  });

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function meta(name) {
    var el = document.querySelector('meta[property="' + name + '"]')
      || document.querySelector('meta[name="' + name + '"]')
      || document.querySelector('meta[itemprop="' + name + '"]');
    return el ? (el.getAttribute('content') || '').trim() : '';
  }

  function cleanText(value) {
    return String(value || '').replace(/[\u00a0\u200b\ufeff]/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function isInline(tag) {
    return ['span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'small', 'code',
      'mark', 'sub', 'sup', 'br', 'img', 'time', 'label', 'font', 'del', 'ins'].indexOf(tag) !== -1;
  }

  function shouldSkip(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName.toLowerCase();
    if (['script', 'style', 'noscript', 'iframe', 'form', 'button', 'nav', 'aside',
      'footer', 'svg', 'video', 'audio', 'canvas', 'select', 'textarea'].indexOf(tag) !== -1) return true;
    var cls = String(node.className || '');
    var id = String(node.id || '');
    if (/(^|[-_\s])(ad|ads|advert|banner|share|comment|related|recommend|qrcode|sidebar|toolbar|popup)([-_\s]|$)/i.test(cls + ' ' + id)) return true;
    var style = String(node.getAttribute('style') || '');
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)) return true;
    if (node.getAttribute('aria-hidden') === 'true') return true;
    return false;
  }

  function pickContainer(host, wechat) {
    if (wechat) {
      var wc = $('#js_content') || $('.rich_media_content');
      if (wc) return wc;
    }
    var selectors = [
      'article', '[itemprop="articleBody"]', 'main article', '.post-content',
      '.article-content', '.article-body', '.entry-content', '.rich_media_content',
      '.markdown-body', '#articleContent', '#content', 'main', '.content'
    ];
    var best = null;
    var bestScore = 0;
    selectors.forEach(function (selector) {
      var nodes = document.querySelectorAll(selector);
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        var text = cleanText(node.textContent || '');
        if (text.length < 120) continue;
        var paragraphs = node.querySelectorAll('p').length;
        var headings = node.querySelectorAll('h1,h2,h3,h4').length;
        var score = Math.min(text.length, 30000) + paragraphs * 60 + headings * 30;
        if (score > bestScore) {
          bestScore = score;
          best = node;
        }
      }
    });
    return best || $('body');
  }

  function absoluteUrl(src) {
    if (!src) return '';
    try {
      return new URL(src, location.href).href;
    } catch (error) {
      return src;
    }
  }

  function sanitizeInline(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    var nodes = tpl.content.querySelectorAll('*');
    for (var i = nodes.length - 1; i >= 0; i--) {
      var el = nodes[i];
      var tag = el.tagName.toLowerCase();
      if (tag === 'img') {
        el.remove();
        continue;
      }
      if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object') {
        el.remove();
        continue;
      }
      if (['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'small', 'code', 'mark',
        'sub', 'sup', 'br', 'span', 'a'].indexOf(tag) === -1) {
        while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
        el.remove();
        continue;
      }
      var safeStyle = safeInlineStyle(el.getAttribute('style'));
      var attrs = Array.prototype.slice.call(el.attributes);
      attrs.forEach(function (attr) {
        var keep = tag === 'a' && attr.name === 'href' && /^(https?:|mailto:|#)/i.test(attr.value);
        if (!keep) el.removeAttribute(attr.name);
      });
      if (safeStyle) el.setAttribute('style', safeStyle);
      if (tag === 'a') {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }
    return tpl.innerHTML.trim();
  }

  function rgbToHex(color) {
    var value = String(color || '').trim();
    if (!value || value === 'transparent') return '';
    var m = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:[\s,/]+([\d.]+))?/i);
    if (!m) return /^#[0-9a-f]{3,8}$/i.test(value) ? value : '';
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return '';
    return '#' + [m[1], m[2], m[3]].map(function (n) {
      return ('0' + parseInt(n, 10).toString(16)).slice(-2);
    }).join('');
  }

  function isDark(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return false;
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 < 110;
  }

  var SAFE_INLINE_PROPS = ['color', 'background-color', 'font-size', 'font-weight',
    'font-style', 'font-family', 'text-decoration', 'letter-spacing'];

  function safeInlineStyle(value) {
    return String(value || '').split(';').map(function (part) { return part.trim(); })
      .filter(function (decl) {
        if (!decl || /url\(|expression|javascript:|@import/i.test(decl)) return false;
        var name = decl.split(':')[0].trim().toLowerCase();
        return SAFE_INLINE_PROPS.indexOf(name) !== -1;
      }).join(';');
  }

  function computedBlockStyle(el) {
    var cs = window.getComputedStyle(el);
    var fontSize = parseFloat(cs.fontSize) || 16;
    var lineHeight = parseFloat(cs.lineHeight) || fontSize * 1.75;
    var borderWidth = parseFloat(cs.borderLeftWidth) || 0;
    return {
      color: rgbToHex(cs.color),
      background: rgbToHex(cs.backgroundColor),
      fontSize: Math.round(fontSize * 10) / 10,
      fontWeight: cs.fontWeight || 'normal',
      fontStyle: cs.fontStyle || 'normal',
      fontFamily: (cs.fontFamily || '').replace(/["']/g, '').split(',')[0].trim(),
      textAlign: cs.textAlign || 'left',
      lineHeight: Math.round(lineHeight / fontSize * 100) / 100,
      borderLeftColor: borderWidth >= 2 ? rgbToHex(cs.borderLeftColor) : ''
    };
  }

  function extractStyle(container) {
    var p = container.querySelector('p') || container;
    var ps = window.getComputedStyle(p);
    var cs = window.getComputedStyle(container);
    var fontSize = parseFloat(ps.fontSize) || 16;
    var lineHeight = parseFloat(ps.lineHeight) || fontSize * 1.75;
    var spacing = parseFloat(ps.marginBottom) || fontSize * 0.8;
    var color = rgbToHex(ps.color);
    var background = rgbToHex(cs.backgroundColor);
    var family = (ps.fontFamily || '').replace(/["']/g, '').split(',')[0].trim();
    var maxWidth = parseFloat(cs.maxWidth) || Math.min(container.clientWidth || 750, 900);
    return {
      fontFamily: family,
      fontSize: fontSize,
      lineHeight: Math.round(lineHeight / fontSize * 100) / 100,
      color: color,
      background: background,
      paragraphSpacing: Math.round(spacing * 10) / 10,
      maxWidth: Math.round(maxWidth),
      css: '.article-body{font-family:' + (family || 'sans-serif') + ';font-size:' + fontSize
        + 'px;line-height:' + Math.round(lineHeight / fontSize * 100) / 100
        + ';color:' + color + ';max-width:' + Math.round(maxWidth) + 'px;}'
        + '\n.article-body p{margin:0 0 ' + Math.round(spacing * 10) / 10 + 'px;}'
    };
  }

  function extractArticle() {
    var host = location.hostname.replace(/^www\./, '');
    var wechat = host === 'mp.weixin.qq.com';
    var container = pickContainer(host, wechat);
    var blocks = [];
    var seenImages = {};

    var titleEl = wechat ? ($('#activity-name') || $('.rich_media_title')) : ($('h1') || $('[itemprop="headline"]'));
    var title = cleanText(titleEl ? titleEl.textContent : (meta('og:title') || document.title || '未命名文章'));

    var authorEl = wechat ? ($('#js_author_name') || $('.rich_media_meta_text')) : ($('.author') || $('[rel="author"]'));
    var author = cleanText(authorEl ? authorEl.textContent : meta('author'));
    var publishedAt = cleanText(wechat ? ($('#publish_time') || $('#ct') || {}).textContent
      : (meta('article:published_time') || meta('datePublished')));
    var siteName = cleanText(meta('og:site_name')) || host;

    var cover = meta('og:image') || meta('twitter:image') || meta('itemprop:image');
    if (!cover && wechat) {
      var hd = $('#js_cover') || $('.rich_media_thumb');
      cover = hd ? (hd.getAttribute('data-src') || hd.getAttribute('src') || '') : '';
    }
    cover = absoluteUrl(cover);

    function pushImage(img) {
      var src = img.getAttribute('data-src') || img.getAttribute('data-original')
        || img.getAttribute('data-url') || img.currentSrc || img.src;
      if (!src) return;
      if (/^data:/i.test(src) && src.length < 800) return;
      var url = absoluteUrl(src);
      if (seenImages[url]) return;
      var w = parseInt(img.getAttribute('width'), 10) || parseInt(img.getAttribute('data-width'), 10) || img.naturalWidth || 0;
      var h = parseInt(img.getAttribute('height'), 10) || parseInt(img.getAttribute('data-height'), 10) || img.naturalHeight || 0;
      if ((w && w < 24) || (h && h < 24)) return;
      seenImages[url] = true;
      var alt = cleanText(img.getAttribute('alt') || '');
      blocks.push({
        type: 'image',
        src: url,
        alt: alt,
        width: w,
        height: h,
        text: alt ? '[图片：' + alt + ']' : '[图片]'
      });
    }

    function pushBlock(type, el, extra) {
      var imgs = el.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) pushImage(imgs[i]);
      var text = cleanText(el.textContent || '');
      if (text.length < 2) return;
      var style = computedBlockStyle(el);
      var detected = type;
      if (type === 'paragraph') {
        if (style.background && isDark(style.background)) detected = 'code';
        else if (style.background || parseFloat((window.getComputedStyle(el).borderLeftWidth || '0')) >= 2) detected = 'quote';
      }
      var block = Object.assign({
        type: detected,
        text: text,
        html: sanitizeInline(el.innerHTML),
        style: style
      }, extra || {});
      if (detected === 'code') block.html = '';
      blocks.push(block);
    }

    function hasBlockChild(el) {
      var children = el.children;
      for (var i = 0; i < children.length; i++) {
        if (children[i].tagName === 'BR') continue;
        if (!isInline(children[i].tagName.toLowerCase())) return true;
      }
      return false;
    }

    function walk(node) {
      if (!node || shouldSkip(node)) return;
      if (node.nodeType === 3) {
        var t = cleanText(node.nodeValue);
        if (t.length > 30) blocks.push({ type: 'paragraph', text: t, html: '' });
        return;
      }
      if (node.nodeType !== 1) return;

      var tag = node.tagName.toLowerCase();
      if (tag === 'img') {
        pushImage(node);
        return;
      }
      if (/^h[1-6]$/.test(tag)) {
        pushBlock('heading', node, { level: parseInt(tag.charAt(1), 10) });
        return;
      }
      if (tag === 'blockquote') {
        pushBlock('quote', node);
        return;
      }
      if (tag === 'pre') {
        blocks.push({
          type: 'code',
          text: cleanText(node.textContent || ''),
          html: '',
          style: computedBlockStyle(node)
        });
        return;
      }
      if (tag === 'ul' || tag === 'ol') {
        var items = [];
        var lis = node.querySelectorAll(':scope > li');
        for (var i = 0; i < lis.length; i++) {
          var itemText = cleanText(lis[i].textContent || '');
          if (itemText.length >= 2) {
            items.push({ text: itemText, html: sanitizeInline(lis[i].innerHTML) });
          }
        }
        if (items.length) blocks.push({ type: 'list', items: items, ordered: tag === 'ol', text: items.map(function (x) { return x.text; }).join('\n') });
        return;
      }
      if (tag === 'figure') {
        var caption = node.querySelector('figcaption');
        if (caption) pushBlock('paragraph', caption);
        var figImgs = node.querySelectorAll('img');
        for (var j = 0; j < figImgs.length; j++) pushImage(figImgs[j]);
        return;
      }
      var leaf = ['p', 'div', 'section', 'li', 'figcaption', 'span'].indexOf(tag) !== -1 && !hasBlockChild(node);
      if (leaf) {
        pushBlock('paragraph', node);
        return;
      }
      var children = node.childNodes;
      for (var k = 0; k < children.length; k++) walk(children[k]);
    }

    var topNodes = container.childNodes;
    for (var n = 0; n < topNodes.length; n++) walk(topNodes[n]);

    if (!cover) {
      for (var b = 0; b < blocks.length; b++) {
        if (blocks[b].type === 'image' && (blocks[b].width > 300 || !blocks[b].width)) {
          cover = blocks[b].src;
          break;
        }
      }
    }

    return {
      title: title,
      author: author,
      source: siteName,
      siteName: siteName,
      url: location.href,
      cover: cover,
      publishedAt: publishedAt,
      extractedAt: new Date().toISOString(),
      style: extractStyle(container),
      blocks: blocks
    };
  }
})();
