/* 纯 Canvas 长图排版：不依赖 html2canvas，支持中文换行、图片与分段打包。 */
(function (global) {
  'use strict';

  var ACCENT = '#4f46e5';
  var INK = '#2f3331';
  var MUTED = '#8a8f8c';
  var FONT = '"Microsoft YaHei", "PingFang SC", "Helvetica Neue", Arial, sans-serif';

  function stripTags(html) {
    return String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  function blockText(block) {
    return stripTags(block.text || '') || stripTags(block.html || '');
  }

  function tokenize(text) {
    var tokens = [];
    var buffer = '';
    Array.from(String(text)).forEach(function (ch) {
      var cjk = /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch);
      if (cjk || ch === ' ') {
        if (buffer) { tokens.push(buffer); buffer = ''; }
        tokens.push(ch);
      } else {
        buffer += ch;
      }
    });
    if (buffer) tokens.push(buffer);
    return tokens;
  }

  function wrapLines(ctx, text, maxWidth) {
    var out = [];
    String(text || '').split('\n').forEach(function (paragraph) {
      var tokens = tokenize(paragraph);
      var line = '';
      tokens.forEach(function (token) {
        if (token === ' ') {
          if (!line) return;
          if (ctx.measureText(line + ' ').width <= maxWidth) line += ' ';
          return;
        }
        var candidate = line + token;
        if (ctx.measureText(candidate).width > maxWidth && line) {
          out.push(line);
          line = token;
        } else {
          line = candidate;
        }
      });
      out.push(line);
    });
    return out.length ? out : [''];
  }

  function setFont(ctx, size, weight) {
    ctx.font = (weight || '400') + ' ' + size + 'px ' + FONT;
  }

  function weightOf(value) {
    var v = String(value || '');
    if (/^(bold|[6-9]00)$/i.test(v)) return '700';
    return '400';
  }

  function isDark(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return false;
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 < 110;
  }

  function dataUrlFor(src, resolved) {
    if (!src) return '';
    if (/^data:image\//i.test(src)) return src;
    return (resolved && resolved[src]) || '';
  }

  function loadImage(src, resolved) {
    var dataUrl = dataUrlFor(src, resolved);
    if (!dataUrl) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = dataUrl;
    });
  }

  async function prepare(article, options) {
    var resolved = article.resolvedImages || {};
    var items = [];
    var measure = document.createElement('canvas').getContext('2d');
    var contentWidth = options.width - options.padding * 2;
    var includeImages = options.includeImages !== false;

    var imageTasks = (article.blocks || []).map(function (block) {
      if (block.type !== 'image' || !includeImages) return Promise.resolve(null);
      return loadImage(block.src, resolved);
    });
    var loaded = await Promise.all(imageTasks);

    function addText(kind, text, size, weight, color, lineHeight, marginTop, marginBottom, extra) {
      setFont(measure, size, weight);
      var lines = wrapLines(measure, text, contentWidth - (kind === 'quote' ? 24 : 0));
      var item = {
        kind: kind, lines: lines, size: size, weight: weight, color: color,
        lineHeight: lineHeight, marginTop: marginTop, marginBottom: marginBottom,
        height: marginTop + lines.length * lineHeight + marginBottom
      };
      if (extra) Object.assign(item, extra);
      items.push(item);
    }

    items.push({ kind: 'header', height: 62 });
    if (article.title) addText('title', article.title, 34, '700', INK, 50, 26, 12);

    var meta = [];
    if (article.author) meta.push('作者：' + article.author);
    if (article.source) meta.push('来源：' + article.source);
    if (article.publishedAt) meta.push('发布于：' + article.publishedAt);
    if (meta.length) addText('meta', meta.join('  ·  '), 15, '400', MUTED, 26, 0, 16);

    (article.blocks || []).forEach(function (block, index) {
      var text = blockText(block);
      var st = block.style || {};
      var size = parseFloat(st.fontSize) || 0;
      var weight = weightOf(st.fontWeight) || '400';
      var color = st.color || '';
      var bg = st.background || '';
      var border = st.borderLeftColor || '';
      var extra = { bg: bg, border: border };

      if (block.type === 'heading') {
        addText('heading', text, size || (block.level === 1 ? 26 : 22), '700', color || ACCENT,
          38, 24, 10, extra);
      } else if (block.type === 'quote') {
        addText('quote', text, size || 18, weight, color || '#555555', 32, 12, 16, extra);
      } else if (block.type === 'list') {
        var listText = (block.items || []).map(function (item, i) {
          return (block.ordered ? (i + 1) + '. ' : '• ') + stripTags(item.text || item.html);
        }).join('\n');
        addText('list', listText, 19, '400', INK, 34, 6, 14);
      } else if (block.type === 'code') {
        addText('code', text, size || 16, '400', color || (isDark(bg) ? '#ffffff' : '#555555'),
          28, 10, 16, extra);
      } else if (block.type === 'image') {
        var img = loaded[index];
        if (img) {
          var w = Math.min(contentWidth, img.naturalWidth);
          var h = Math.round(w * img.naturalHeight / img.naturalWidth);
          items.push({ kind: 'image', img: img, width: w, height: h, alt: block.alt || '',
            marginTop: 16, marginBottom: 18, totalHeight: 16 + h + 18 });
        } else {
          items.push({
            kind: 'imageMissing', src: block.src || '', alt: block.alt || '',
            marginTop: 14, marginBottom: 16, totalHeight: 118
          });
        }
      } else if (text) {
        addText('paragraph', text, size || 19, weight, color || INK,
          Math.round((st.lineHeight || 1.8) * (size || 19)), 0, 16, extra);
      }
    });

    addText('footer', '文萃图文工具箱 · 本地免费生成 · ' + new Date().toLocaleDateString('zh-CN'),
      13, '400', MUTED, 24, 24, 18);

    var cssHeight = options.padding * 2;
    items.forEach(function (item) { cssHeight += item.totalHeight || item.height; });
    return { items: items, cssHeight: Math.ceil(cssHeight) };
  }

  function drawRoundRect(ctx, x, y, w, h, r, fill) {
    ctx.fillStyle = fill;
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    } else {
      ctx.fillRect(x, y, w, h);
    }
  }

  async function render(article, options) {
    options = Object.assign({ width: 750, padding: 48, scale: 2, includeImages: true }, options || {});
    var layout = await prepare(article, options);
    var limit = options.allowTall ? 60000 : 28000;
    if (layout.cssHeight * options.scale > limit) {
      throw new Error(options.allowTall
        ? '文章过长，超出浏览器画布上限，请分多次合成导出'
        : '文章过长，单张长图会超出浏览器画布上限；请改用「分段长图」导出');
    }
    var canvas = document.createElement('canvas');
    canvas.width = options.width * options.scale;
    canvas.height = layout.cssHeight * options.scale;
    var ctx = canvas.getContext('2d');
    ctx.scale(options.scale, options.scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, options.width, layout.cssHeight);

    var y = options.padding;
    var contentWidth = options.width - options.padding * 2;

    layout.items.forEach(function (item) {
      if (item.kind === 'header') {
        ctx.fillStyle = ACCENT;
        ctx.fillRect(0, 0, options.width, item.height - 18);
        ctx.fillStyle = '#ffffff';
        setFont(ctx, 18, '700');
        ctx.fillText('文萃图文工具箱', options.padding, 40);
        setFont(ctx, 12, '400');
        ctx.textAlign = 'right';
        ctx.fillText('网页 / 公众号文章长图', options.width - options.padding, 39);
        ctx.textAlign = 'left';
        y += item.height;
        return;
      }

      if (item.kind === 'imageMissing') {
        y += item.marginTop;
        ctx.strokeStyle = '#c9ced8';
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(options.padding, y, contentWidth, 88);
        ctx.setLineDash([]);
        ctx.fillStyle = MUTED;
        setFont(ctx, 14, '400');
        ctx.fillText('[图片未能载入] ' + (item.alt || ''), options.padding + 14, y + 30);
        ctx.font = '12px ' + FONT;
        ctx.fillText(item.src.slice(0, 90), options.padding + 14, y + 54);
        y += 88 + item.marginBottom;
        return;
      }

      if (item.kind === 'image') {
        y += item.marginTop;
        var x = (options.width - item.width) / 2;
        drawRoundRect(ctx, x, y, item.width, item.height, 6, '#f2f4f3');
        ctx.drawImage(item.img, x, y, item.width, item.height);
        if (item.alt) {
          ctx.fillStyle = MUTED;
          setFont(ctx, 13, '400');
          ctx.textAlign = 'center';
          ctx.fillText(item.alt, options.width / 2, y + item.height + 18);
          ctx.textAlign = 'left';
        }
        y += item.height + item.marginBottom;
        return;
      }

      y += item.marginTop || 0;
      setFont(ctx, item.size, item.weight);
      ctx.fillStyle = item.color;

      var blockHeight = item.lines.length * item.lineHeight + 12;
      if (item.bg) {
        ctx.fillStyle = item.bg;
        ctx.fillRect(options.padding, y - 6, contentWidth, blockHeight);
      } else if (item.kind === 'quote') {
        ctx.fillStyle = '#f2f4ff';
        ctx.fillRect(options.padding, y - 6, contentWidth, blockHeight);
      } else if (item.kind === 'code') {
        ctx.fillStyle = '#f6f6f6';
        ctx.fillRect(options.padding, y - 6, contentWidth, blockHeight);
      }
      if (item.kind === 'heading' || item.border) {
        ctx.fillStyle = item.border || ACCENT;
        ctx.fillRect(options.padding, y - 6, 3, blockHeight);
      }
      ctx.fillStyle = item.color;

      var textX = options.padding + (item.kind === 'quote' || item.border ? 16 : 0);
      item.lines.forEach(function (line, i) {
        ctx.fillText(line, textX, y + i * item.lineHeight + item.size + 2);
      });
      y += item.lines.length * item.lineHeight + (item.marginBottom || 0);
    });

    return { canvas: canvas, width: canvas.width, height: canvas.height, cssHeight: layout.cssHeight };
  }

  function canvasBytes(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) { reject(new Error('PNG 生成失败')); return; }
        blob.arrayBuffer().then(function (buffer) { resolve(new Uint8Array(buffer)); }).catch(reject);
      }, 'image/png');
    });
  }

  async function renderSegments(article, options) {
    var full = await render(article, Object.assign({}, options, { allowTall: true }));
    var segmentCss = (options && options.segmentHeight) || 1400;
    var segmentPx = segmentCss * (options && options.scale ? options.scale : 2);
    var canvases = [];
    for (var srcY = 0; srcY < full.height; srcY += segmentPx) {
      var h = Math.min(segmentPx, full.height - srcY);
      var page = document.createElement('canvas');
      page.width = full.width;
      page.height = h + 54 * (options && options.scale ? options.scale : 2);
      var ctx = page.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, page.width, page.height);
      ctx.drawImage(full.canvas, 0, srcY, full.width, h, 0, 0, full.width, h);
      ctx.fillStyle = ACCENT;
      ctx.fillRect(0, page.height - 54 * (options && options.scale ? options.scale : 2),
        page.width, 54 * (options && options.scale ? options.scale : 2));
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ' + (16 * (options && options.scale ? options.scale : 2)) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText('文萃图文工具箱  ·  ' + (canvases.length + 1) + ' / ' + Math.ceil(full.height / segmentPx),
        page.width / 2, page.height - 18 * (options && options.scale ? options.scale : 2));
      ctx.textAlign = 'left';
      canvases.push(page);
    }
    return canvases;
  }

  async function zipSegments(canvases) {
    var zip = new WTZip();
    for (var i = 0; i < canvases.length; i++) {
      var bytes = await canvasBytes(canvases[i]);
      zip.add('page-' + String(i + 1).padStart(2, '0') + '.png', bytes);
    }
    return zip.generate('application/zip');
  }

  global.WTRender = {
    render: render,
    renderSegments: renderSegments,
    zipSegments: zipSegments,
    stripTags: stripTags
  };
})(typeof window !== 'undefined' ? window : globalThis);
