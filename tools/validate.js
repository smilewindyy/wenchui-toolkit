/* 静态校验：manifest、JS 语法、引用的本地文件、DOCX/ZIP 结构。 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP = path.join(__dirname, '.tmp');
const errors = [];
const checks = [];

function check(name, fn) {
  try {
    fn();
    checks.push('  OK  ' + name);
  } catch (error) {
    errors.push(name + ' -> ' + (error && error.message ? error.message : String(error)));
    checks.push(' FAIL  ' + name);
  }
}

function must(condition, message) {
  if (!condition) throw new Error(message);
}

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(function (entry) {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

check('manifest.json 可解析且字段完整', function () {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  must(manifest.manifest_version === 3, '必须是 MV3');
  must(manifest.action && manifest.action.default_popup, '缺少 action.default_popup');
  must(manifest.background && manifest.background.service_worker, '缺少后台 service worker');
  must(manifest.content_scripts && manifest.content_scripts.length, '缺少内容脚本');
});

const allFiles = listFiles(ROOT).filter(function (f) {
  return !f.includes(path.join('tools', '.tmp'));
});

allFiles.filter(function (f) { return f.endsWith('.js'); }).forEach(function (file) {
  check('JS 语法 ' + path.relative(ROOT, file), function () {
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
  });
});

check('HTML 引用的本地资源都存在', function () {
  allFiles.filter(function (f) { return f.endsWith('.html'); }).forEach(function (file) {
    const html = fs.readFileSync(file, 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(function (m) { return m[1]; });
    refs.forEach(function (ref) {
      if (/^(https?:|#|data:)/.test(ref)) return;
      const target = path.resolve(path.dirname(file), ref.split('?')[0]);
      must(fs.existsSync(target), path.relative(ROOT, file) + ' 引用了不存在的 ' + ref);
    });
  });
});

check('manifest 引用的本地资源都存在', function () {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const refs = [];
  if (manifest.action && manifest.action.default_popup) refs.push(manifest.action.default_popup);
  if (manifest.background) refs.push(manifest.background.service_worker);
  (manifest.content_scripts || []).forEach(function (cs) { (cs.js || []).forEach(function (f) { refs.push(f); }); });
  Object.values((manifest.action && manifest.action.default_icon) || {}).forEach(function (f) { refs.push(f); });
  Object.values(manifest.icons || {}).forEach(function (f) { refs.push(f); });
  refs.forEach(function (ref) {
    must(fs.existsSync(path.join(ROOT, ref)), '缺少 ' + ref);
  });
});

check('content.js 消息处理器依赖的函数已定义', function () {
  const src = fs.readFileSync(path.join(ROOT, 'content/content.js'), 'utf8');
  must(/function\s+extractArticle\s*\(/.test(src), '缺少 extractArticle 定义');
  must(/extractArticle\(\)/.test(src), '缺少 extractArticle 调用');
});

check('无内联脚本与内联事件处理器', function () {
  allFiles.filter(function (f) { return f.endsWith('.html'); }).forEach(function (file) {
    const html = fs.readFileSync(file, 'utf8');
    must(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), path.relative(ROOT, file) + ' 含内联脚本');
    must(!/\son(click|load|error|change|input)=/i.test(html), path.relative(ROOT, file) + ' 含内联事件属性');
  });
});

async function testDocx() {
  const sandbox = {
    console, TextEncoder, Blob, atob, Uint8Array, ArrayBuffer, DataView,
    Promise, Date, Math, JSON, Object, String, Number, Array, Error,
    setTimeout, clearTimeout,
    Image: class {
      set src(value) {
        this.naturalWidth = 120;
        this.naturalHeight = 80;
        Promise.resolve().then(() => { if (this.onload) this.onload(); });
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  ['lib/zip.js', 'lib/docx.js'].forEach(function (rel) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
  });
  const article = {
    title: '校验用文章 & <标题>',
    author: '测试',
    source: '本地校验',
    blocks: [
      { type: 'heading', level: 1, text: '第一节', html: '' },
      { type: 'paragraph', text: '正文含中文与 <标签> & 符号', html: '', style: { color: '#C0392B', fontSize: '18', background: '#FFF0F0' } },
      { type: 'list', ordered: false, items: [{ text: '要点一', html: '' }, { text: '要点二', html: '' }], text: '要点一\n要点二' },
      { type: 'code', text: 'const x = 1 < 2;', html: '' },
      { type: 'image', src: 'https://example.com/pic.png', alt: '测试图片', text: '[图片]' }
    ],
    resolvedImages: {
      'https://example.com/pic.png': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    }
  };
  const blob = await sandbox.WTDocx.build(article);
  fs.mkdirSync(TMP, { recursive: true });
  const out = path.join(TMP, 'sample-' + Date.now() + '.docx');
  fs.writeFileSync(out, Buffer.from(await blob.arrayBuffer()));

  const result = execFileSync('python', ['-c', [
    'import sys, zipfile, xml.dom.minidom as m',
    'p=sys.argv[1]',
    'z=zipfile.ZipFile(p)',
    'bad=z.testzip()',
    'assert bad is None, bad',
    'names=z.namelist()',
    'for n in names:',
    '    if n.endswith(".xml") or n.endswith(".rels"):',
    '        m.parseString(z.read(n))',
    'assert "word/document.xml" in names',
    'assert "word/styles.xml" in names',
    'doc=z.read("word/document.xml").decode("utf-8")',
    'for word in ["校验用文章", "第一节", "正文含中文", "要点一", "const x"]:',
    '    assert word in doc, word',
    'assert "C0392B" in doc and "FFF0F0" in doc',
    'assert "<w:drawing>" in doc and "rIdImg1" in doc',
    'assert "word/media/image1.png" in names',
    'rels=z.read("word/_rels/document.xml.rels").decode("utf-8")',
    'assert "image1.png" in rels',
    'print(len(names))'
  ].join('\n'), out], { encoding: 'utf8' }).trim();
  checks.push('  OK  DOCX 结构与 XML 解析（' + result + ' 个部件）');
}

(async function () {
  await testDocx().catch(function (error) {
    errors.push('DOCX 结构 -> ' + (error && error.message ? error.message : String(error)));
    checks.push(' FAIL  DOCX 结构');
  });
  console.log(checks.join('\n'));
  if (errors.length) {
    console.error('\n校验失败 ' + errors.length + ' 项：\n' + errors.map(function (e) { return ' - ' + e; }).join('\n'));
    process.exit(1);
  }
  console.log('\n全部校验通过。');
})();
