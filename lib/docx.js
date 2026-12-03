/* 纯前端 DOCX 生成器：手写 OOXML + WTZip，支持标题层级、行内格式与嵌入图片。 */
(function (global) {
  'use strict';

  var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
  var DRAW_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
  var A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  var PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function base64Bytes(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i) & 0xFF;
    return bytes;
  }

  function extOf(mime) {
    var map = {
      'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
      'image/gif': 'gif', 'image/bmp': 'bmp', 'image/webp': 'webp'
    };
    return map[mime] || 'png';
  }

  function loadImageInfo(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        resolve({ width: img.naturalWidth || 600, height: img.naturalHeight || 400, dataUrl: dataUrl });
      };
      img.onerror = function () { resolve(null); };
      img.src = dataUrl;
    });
  }

  /* Word 对 webp 支持不稳定，转成 PNG 再嵌入。 */
  async function normalizeDataUrl(dataUrl) {
    var match = /^data:(image\/[a-z0-9+.-]+);base64,([\s\S]+)$/i.exec(dataUrl || '');
    if (!match) return null;
    var mime = match[1].toLowerCase();
    if (mime === 'image/webp' || mime === 'image/svg+xml') {
      if (typeof document === 'undefined') return null;
      var info = await loadImageInfo(dataUrl);
      if (!info) return null;
      var canvas = document.createElement('canvas');
      var img = new Image();
      await new Promise(function (resolve) {
        img.onload = resolve;
        img.onerror = resolve;
        img.src = dataUrl;
      });
      if (!img.naturalWidth) return null;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      return canvas.toDataURL('image/png');
    }
    return dataUrl;
  }

  function run(text, style) {
    style = style || {};
    var rpr = '<w:rPr>';
    rpr += '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="' + (style.eastAsia || '宋体') + '"/>';
    if (style.bold) rpr += '<w:b/>';
    if (style.italic) rpr += '<w:i/>';
    if (style.underline) rpr += '<w:u w:val="single"/>';
    if (style.color) rpr += '<w:color w:val="' + esc(style.color).replace('#', '') + '"/>';
    if (style.size) rpr += '<w:sz w:val="' + Math.round(style.size * 2) + '"/><w:szCs w:val="' + Math.round(style.size * 2) + '"/>';
    rpr += '</w:rPr>';
    var segments = String(text == null ? '' : text).split('\n').map(function (line) {
      return '<w:t xml:space="preserve">' + esc(line) + '</w:t>';
    }).join('<w:br/>');
    return '<w:r>' + rpr + segments + '</w:r>';
  }

  function plainText(html) {
    return String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'");
  }

  function inlineRuns(html, baseStyle, fallbackText) {
    baseStyle = baseStyle || {};
    if (!html) return run(fallbackText || '', baseStyle);
    if (typeof document === 'undefined') return run(fallbackText || plainText(html), baseStyle);
    var tpl = document.createElement('template');
    tpl.innerHTML = html;
    var out = [];

    function walk(node, style) {
      if (node.nodeType === 3) {
        var text = String(node.nodeValue || '');
        if (text) out.push(run(text, style));
        return;
      }
      if (node.nodeType !== 1) return;
      var tag = node.tagName.toLowerCase();
      var next = Object.assign({}, style);
      if (tag === 'b' || tag === 'strong') next.bold = true;
      if (tag === 'i' || tag === 'em') next.italic = true;
      if (tag === 'u') next.underline = true;
      if (tag === 'code' || tag === 'pre') {
        next.eastAsia = 'Consolas';
        next.color = '#444444';
      }
      if (tag === 'br') {
        out.push('<w:r><w:br/></w:r>');
        return;
      }
      var href = tag === 'a' ? node.getAttribute('href') : '';
      var children = node.childNodes;
      for (var i = 0; i < children.length; i++) walk(children[i], next);
      if (href && /^https?:/i.test(href)) {
        out.push(run('（' + href + '）', { size: 9, color: '#666666' }));
      }
    }

    var nodes = tpl.content.childNodes;
    for (var i = 0; i < nodes.length; i++) walk(nodes[i], baseStyle);
    return out.length ? out.join('') : run('', baseStyle);
  }

  function paragraph(inner, props) {
    return '<w:p>' + (props ? '<w:pPr>' + props + '</w:pPr>' : '') + inner + '</w:p>';
  }

  function pictureXml(image, index) {
    var maxEmu = 5486400;
    var emuW = Math.round(image.width * 9525);
    var emuH = Math.round(image.height * 9525);
    if (emuW > maxEmu) {
      emuH = Math.round(emuH * maxEmu / emuW);
      emuW = maxEmu;
    }
    var id = index + 1;
    return '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing>'
      + '<wp:inline distT="0" distB="0" distL="0" distR="0">'
      + '<wp:extent cx="' + emuW + '" cy="' + emuH + '"/>'
      + '<wp:effectExtent l="0" t="0" r="0" b="0"/>'
      + '<wp:docPr id="' + id + '" name="图片 ' + id + '"/>'
      + '<wp:cNvGraphicFramePr/>'
      + '<a:graphic xmlns:a="' + A_NS + '"><a:graphicData uri="' + PIC_NS + '">'
      + '<pic:pic><pic:nvPicPr><pic:cNvPr id="' + id + '" name="image' + id + '.' + image.ext + '"/>'
      + '<pic:cNvPicPr/></pic:nvPicPr>'
      + '<pic:blipFill><a:blip r:embed="' + image.rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
      + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + emuW + '" cy="' + emuH + '"/></a:xfrm>'
      + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
      + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }

  function contentTypes() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Default Extension="png" ContentType="image/png"/>'
      + '<Default Extension="jpg" ContentType="image/jpeg"/>'
      + '<Default Extension="jpeg" ContentType="image/jpeg"/>'
      + '<Default Extension="gif" ContentType="image/gif"/>'
      + '<Default Extension="bmp" ContentType="image/bmp"/>'
      + '<Default Extension="webp" ContentType="image/webp"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
      + '</Types>';
  }

  function rootRels() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="' + REL_NS + '">'
      + '<Relationship Id="rId1" Type="' + R_NS + '/officeDocument" Target="word/document.xml"/>'
      + '</Relationships>';
  }

  function documentRels(media) {
    var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="' + REL_NS + '">'
      + '<Relationship Id="rId1" Type="' + R_NS + '/styles" Target="styles.xml"/>';
    media.forEach(function (m) {
      xml += '<Relationship Id="' + m.rid + '" Type="' + R_NS + '/image" Target="media/' + m.filename + '"/>';
    });
    return xml + '</Relationships>';
  }

  function styles() {
    function style(id, name, body) {
      return '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' + body + '</w:style>';
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<w:styles xmlns:w="' + W_NS + '">'
      + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体"/>'
      + '<w:sz w:val="22"/></w:rPr></w:rPrDefault>'
      + '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
      + style('Normal', 'Normal', '')
      + style('Title', 'Title', '<w:pPr><w:jc w:val="center"/><w:spacing w:after="220"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/><w:rFonts w:eastAsia="黑体"/></w:rPr>')
      + style('Heading1', 'heading 1', '<w:pPr><w:spacing w:before="280" w:after="140"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="4F46E5"/><w:rFonts w:eastAsia="黑体"/></w:rPr>')
      + style('Heading2', 'heading 2', '<w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="6366F1"/><w:rFonts w:eastAsia="黑体"/></w:rPr>')
      + style('Heading3', 'heading 3', '<w:pPr><w:spacing w:before="200" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr>')
      + style('Quote', 'Quote', '<w:pPr><w:ind w:left="420"/><w:spacing w:after="160"/></w:pPr><w:rPr><w:i/><w:color w:val="666666"/></w:rPr>')
      + style('Code', 'Code', '<w:pPr><w:shd w:fill="F5F5F5"/><w:ind w:left="240"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="Consolas"/><w:sz w:val="20"/></w:rPr>')
      + '</w:styles>';
  }

  async function build(article, options) {
    options = options || {};
    var a = article || {};
    var resolved = a.resolvedImages || {};
    var media = [];
    var usedImages = {};

    async function prepareImage(src) {
      if (!src || usedImages[src] !== undefined) return usedImages[src];
      var dataUrl = resolved[src] || (String(src).indexOf('data:') === 0 ? src : '');
      var result = null;
      if (dataUrl && options.includeImages !== false) {
        var normalized = await normalizeDataUrl(dataUrl);
        var match = normalized && /^data:(image\/[a-z0-9+.-]+);base64,([\s\S]+)$/i.exec(normalized);
        if (match) {
          var info = await loadImageInfo(normalized);
          var w = (info && info.width) || 600;
          var h = (info && info.height) || Math.round(w * 0.6);
          var rid = 'rIdImg' + (media.length + 1);
          var ext = extOf(match[1].toLowerCase());
          media.push({
            rid: rid,
            ext: ext,
            filename: 'image' + (media.length + 1) + '.' + ext,
            bytes: base64Bytes(match[2]),
            width: w,
            height: h
          });
          result = { rid: rid, width: w, height: h, ext: ext };
        }
      }
      usedImages[src] = result;
      return result;
    }

    for (var b = 0; b < (a.blocks || []).length; b++) {
      if (a.blocks[b].type === 'image') await prepareImage(a.blocks[b].src);
    }

    var body = [];
    body.push(paragraph(run(a.title || '未命名文章', { bold: true, size: 22, eastAsia: '黑体' }), '<w:pStyle w:val="Title"/>'));

    var metaParts = [];
    if (a.author) metaParts.push('作者：' + a.author);
    if (a.source) metaParts.push('来源：' + a.source);
    if (a.publishedAt) metaParts.push('发布于：' + a.publishedAt);
    metaParts.push('导出时间：' + new Date().toLocaleString('zh-CN'));
    if (a.url) metaParts.push('原文：' + a.url);
    if (metaParts.length) {
      body.push(paragraph(run(metaParts.join('  ·  '), { size: 9, color: '#888888' }), ''));
    }

    function textStyleOf(block) {
      var st = block.style || {};
      var style = {};
      if (st.color && /^#[0-9a-f]{6}$/i.test(st.color)) style.color = st.color;
      if (st.fontSize) style.size = Math.max(8, Math.min(36, parseFloat(st.fontSize) || 11));
      if (/^(bold|[6-9]00)$/i.test(st.fontWeight || '')) style.bold = true;
      return style;
    }

    function shadingOf(block) {
      var bg = block.style && block.style.background;
      return /^#[0-9a-f]{6}$/i.test(bg || '') ? '<w:shd w:fill="' + bg.slice(1).toUpperCase() + '"/>' : '';
    }

    function darkBackground(block) {
      var bg = (block.style && block.style.background) || '';
      if (!/^#[0-9a-f]{6}$/i.test(bg)) return false;
      var r = parseInt(bg.slice(1, 3), 16);
      var g = parseInt(bg.slice(3, 5), 16);
      var b = parseInt(bg.slice(5, 7), 16);
      return (r * 299 + g * 587 + b * 114) / 1000 < 110;
    }

    (a.blocks || []).forEach(function (block) {
      var shading = shadingOf(block);
      if (block.type === 'heading') {
        var level = Math.min(3, Math.max(1, parseInt(block.level, 10) || 2));
        var headingStyle = Object.assign({ size: level === 1 ? 16 : 14 }, textStyleOf(block));
        body.push(paragraph(inlineRuns(block.html, headingStyle, block.text),
          '<w:pStyle w:val="Heading' + level + '"/>' + shading));
      } else if (block.type === 'quote') {
        var quoteStyle = Object.assign({ color: '#666666', italic: true }, textStyleOf(block));
        body.push(paragraph(inlineRuns(block.html, quoteStyle, block.text), '<w:pStyle w:val="Quote"/>' + shading));
      } else if (block.type === 'list') {
        (block.items || []).forEach(function (item, index) {
          var prefix = block.ordered ? (index + 1) + '. ' : '• ';
          body.push(paragraph(run(prefix, {}) + inlineRuns(item.html || '', {}, item.text), '<w:ind w:left="360"/>'));
        });
      } else if (block.type === 'code') {
        var codeStyle = Object.assign({ size: 10, color: darkBackground(block) ? '#FFFFFF' : '#555555', eastAsia: 'Consolas' }, textStyleOf(block));
        if (darkBackground(block)) codeStyle.color = '#FFFFFF';
        body.push(paragraph(run(block.text || '', codeStyle), '<w:pStyle w:val="Code"/>' + shading));
      } else if (block.type === 'image') {
        var image = usedImages[block.src];
        if (image) {
          body.push(pictureXml(image, media.findIndex(function (m) { return m.rid === image.rid; })));
          if (block.alt) body.push(paragraph(run(block.alt, { size: 9, color: '#888888' }), '<w:jc w:val="center"/>'));
        } else {
          body.push(paragraph(run('[图片未能载入] ' + (block.alt || '') + ' ' + (block.src || ''), { size: 9, color: '#888888' }), '<w:jc w:val="center"/>'));
        }
      } else {
        body.push(paragraph(inlineRuns(block.html || '', textStyleOf(block), block.text || ''), shading));
      }
    });

    body.push(paragraph(run('由 文萃图文工具箱 在本地免费导出', { size: 8, color: '#AAAAAA' }), '<w:jc w:val="center"/>'));

    var documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<w:document xmlns:w="' + W_NS + '" xmlns:r="' + R_NS + '" xmlns:wp="' + DRAW_NS
      + '" xmlns:a="' + A_NS + '" xmlns:pic="' + PIC_NS + '"><w:body>'
      + body.join('')
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
      + '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>'
      + '</w:sectPr></w:body></w:document>';

    var zip = new WTZip();
    zip.add('[Content_Types].xml', contentTypes());
    zip.add('_rels/.rels', rootRels());
    zip.add('word/document.xml', documentXml);
    zip.add('word/styles.xml', styles());
    zip.add('word/_rels/document.xml.rels', documentRels(media));
    media.forEach(function (m) {
      zip.add('word/media/' + m.filename, m.bytes);
    });
    return zip.generate('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }

  global.WTDocx = { build: build, esc: esc };
})(typeof window !== 'undefined' ? window : globalThis);
