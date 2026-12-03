/* 导出预览页：PDF 打印、长图 PNG、分段图片 ZIP、封面预览。 */
(function () {
  'use strict';

  var stage = document.getElementById('stage');
  var primary = document.getElementById('primary');
  var modeTitle = document.getElementById('modeTitle');
  var articleTitle = document.getElementById('articleTitle');
  var hint = document.getElementById('hint');
  var canvases = [];
  var article = null;
  var downloadHandler = null;

  var TITLES = {
    pdf: '导出 PDF · 打印预览',
    long: '长图生成 · PNG 预览',
    segment: '分段长图 · 分段预览',
    cover: '封面提取'
  };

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
    if (style.textAlign && style.textAlign !== 'left') parts.push('text-align:' + style.textAlign);
    if (style.borderLeftColor) parts.push('border-left:3px solid ' + style.borderLeftColor + ';padding-left:12px');
    if (style.lineHeight) parts.push('line-height:' + style.lineHeight);
    return parts.length ? ' style="' + esc(parts.join(';')) + '"' : '';
  }

  function safeInline(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    var nodes = Array.prototype.slice.call(tpl.content.querySelectorAll('*')).reverse();
    nodes.forEach(function (el) {
      var tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'img' || tag === 'object') {
        el.remove();
        return;
      }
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
      if (tag === 'a') {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    });
    return tpl.innerHTML;
  }

  function imageSrc(src) {
    if (!src) return '';
    if (/^data:image\//i.test(src)) return src;
    return (article.resolvedImages && article.resolvedImages[src]) || src;
  }

  function renderPaper(a) {
    var parts = ['<article class="paper">'];
    parts.push('<h1>' + esc(a.title) + '</h1>');
    var meta = [];
    if (a.author) meta.push('作者：' + a.author);
    if (a.source) meta.push('来源：' + a.source);
    if (a.publishedAt) meta.push('发布于：' + a.publishedAt);
    meta.push('原文：' + (a.url || '当前页面'));
    parts.push('<div class="meta">' + esc(meta.join('  ·  ')) + '</div>');

    (a.blocks || []).forEach(function (block) {
      var inline = safeInline(block.html) || esc(block.text || '');
      var styleAttr = blockStyleCss(block.style);
      if (block.type === 'heading') {
        var level = Math.min(3, Math.max(2, parseInt(block.level, 10) || 2));
        parts.push('<h' + level + styleAttr + '>' + inline + '</h' + level + '>');
      } else if (block.type === 'quote') {
        parts.push('<blockquote' + styleAttr + '>' + inline + '</blockquote>');
      } else if (block.type === 'list') {
        var tag = block.ordered ? 'ol' : 'ul';
        parts.push('<' + tag + '>' + (block.items || []).map(function (item) {
          return '<li>' + (safeInline(item.html) || esc(item.text || '')) + '</li>';
        }).join('') + '</' + tag + '>');
      } else if (block.type === 'code') {
        parts.push('<pre' + styleAttr + '>' + esc(block.text || '') + '</pre>');
      } else if (block.type === 'image') {
        var src = imageSrc(block.src);
        if (src) {
          parts.push('<img class="article-image" src="' + esc(src) + '" alt="' + esc(block.alt || '') + '">');
        } else {
          parts.push('<div class="image-missing">[图片未能载入] ' + esc(block.alt || '')
            + '<br><span>' + esc(block.src || '') + '</span></div>');
        }
      } else if (block.text) {
        parts.push('<p' + styleAttr + '>' + inline + '</p>');
      }
    });
    parts.push('<div class="footer">文萃图文工具箱 · 本地免费导出 · ' + esc(new Date().toLocaleString('zh-CN')) + '</div>');
    parts.push('</article>');
    return parts.join('');
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        blob ? resolve(blob) : reject(new Error('PNG 生成失败'));
      }, 'image/png');
    });
  }

  function setPrimary(label, handler) {
    primary.disabled = false;
    primary.textContent = label;
    downloadHandler = handler;
  }

  function fail(message) {
    stage.innerHTML = '<div class="error">' + esc(message) + '</div>';
    primary.textContent = '不可用';
  }

  async function init() {
    var params = new URLSearchParams(location.search);
    var mode = params.get('mode') || 'long';
    var id = params.get('id') || '';
    modeTitle.textContent = TITLES[mode] || '导出预览';

    var payload = await WTClient.send({ type: 'WT_GET_EXPORT', id: id });
    var settings = await WTClient.getSettings();
    article = await WTClient.resolveImages(WTClient.normalize(payload.article), settings);
    articleTitle.textContent = article.title;
    var imageBlocks = (article.blocks || []).filter(function (b) { return b.type === 'image'; });
    var loadedImages = imageBlocks.filter(function (b) {
      return article.resolvedImages && article.resolvedImages[b.src];
    }).length;
    hint.textContent = article.wordCount + ' 字 · ' + article.blocks.length + ' 个内容块'
      + (imageBlocks.length ? ' · 图片 ' + loadedImages + '/' + imageBlocks.length : '');

    if (mode === 'pdf') {
      stage.innerHTML = renderPaper(article);
      Array.prototype.forEach.call(stage.querySelectorAll('img.article-image'), function (img) {
        img.addEventListener('error', function () {
          var box = document.createElement('div');
          box.className = 'image-missing';
          box.textContent = '[图片未能载入] ' + (img.alt || '') + ' · ' + img.src;
          img.parentNode.insertBefore(box, img);
          img.remove();
        });
      });
      hint.textContent += ' · 建议选择「另存为 PDF」，缩放 100%';
      setPrimary('打印 / 另存为 PDF', function () { window.print(); });
      return;
    }

    if (mode === 'cover') {
      var src = imageSrc(article.cover);
      if (!src) {
        fail('没有找到封面图。可以先用「正文采集」再试，或改用「长图生成」。');
        return;
      }
      stage.innerHTML = '<div class="cover-card"><img src="' + esc(src) + '" alt="封面">'
        + '<div class="cover-url">' + esc(article.cover) + '</div></div>';
      setPrimary('下载封面图', async function () {
        var download = src;
        if (!/^data:/i.test(download)) {
          var map = await WTClient.send({ type: 'WT_FETCH_IMAGES', urls: [article.cover] });
          download = map[article.cover] || download;
        }
        if (/^data:/i.test(download)) WTClient.downloadDataUrl(download, WTClient.safeFilename(article.title) + '-封面.png');
        else window.open(download, '_blank');
      });
      return;
    }

    var options = {
      width: parseInt(payload.extra && payload.extra.width, 10) || settings.imageWidth || 750,
      includeImages: settings.includeImages !== false,
      scale: 2
    };

    if (mode === 'long') {
      stage.innerHTML = '<div class="loading">正在排版长图…</div>';
      var result = await WTRender.render(article, options);
      stage.innerHTML = '<div class="canvas-wrap"></div>';
      stage.firstChild.appendChild(result.canvas);
      hint.textContent += ' · ' + result.width + '×' + result.height + ' px';
      setPrimary('下载长图 PNG', async function () {
        WTClient.downloadBlob(await canvasToBlob(result.canvas), WTClient.safeFilename(article.title) + '-长图.png');
      });
      return;
    }

    if (mode === 'segment') {
      stage.innerHTML = '<div class="loading">正在切分图片…</div>';
      canvases = await WTRender.renderSegments(article, Object.assign({ segmentHeight: 1400 }, options));
      stage.innerHTML = '<div class="segment-grid"></div>';
      var grid = stage.firstChild;
      canvases.forEach(function (canvas) {
        var wrap = document.createElement('div');
        wrap.className = 'canvas-wrap';
        wrap.appendChild(canvas);
        grid.appendChild(wrap);
      });
      hint.textContent += ' · 共 ' + canvases.length + ' 张';
      setPrimary('打包下载 ZIP', async function () {
        var zip = await WTRender.zipSegments(canvases);
        WTClient.downloadBlob(zip, WTClient.safeFilename(article.title) + '-分段图片.zip');
      });
      return;
    }

    fail('未知的导出模式：' + mode);
  }

  primary.addEventListener('click', function () {
    if (!downloadHandler) return;
    Promise.resolve(downloadHandler()).catch(function (error) {
      hint.textContent = error && error.message ? error.message : String(error);
    });
  });

  init().catch(function (error) {
    fail(error && error.message ? error.message : String(error));
  });
})();
