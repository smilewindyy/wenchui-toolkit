/* 商店发布包生成器：白名单收集运行时文件，排除 tools/.tmp 与开发笔记，做包内校验。 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'release');
const OUT = path.join(OUT_DIR, 'wenchui-toolkit-v1.0.1.zip');

// 只把这些目录/文件打进扩展包，其余（tools、release、记忆、笔记）一律排除。
const WHITELIST_DIRS = ['background', 'content', 'popup', 'export', 'draft', 'lib', 'docs', 'icons'];
const WHITELIST_FILES = ['manifest.json'];
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

function collect() {
  const files = [];
  WHITELIST_FILES.forEach(function (rel) {
    files.push({ rel: rel, abs: path.join(ROOT, rel) });
  });
  WHITELIST_DIRS.forEach(function (dir) {
    const base = path.join(ROOT, dir);
    if (!fs.existsSync(base)) throw new Error('缺少目录 ' + dir);
    walk(base).forEach(function (abs) {
      if (/\.md$/i.test(abs)) return; // 商店文案/开发笔记不进扩展包
      const rel = path.relative(ROOT, abs).split(path.sep).join('/');
      if (rel === 'docs/index.html') return; // Pages 主页不进扩展包
      files.push({ rel: rel, abs: abs });
    });
  });
  return files;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(function (entry) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return [full];
  });
}

function readData(file) {
  const ext = path.extname(file.abs).toLowerCase();
  if (BINARY_EXT.has(ext)) return new Uint8Array(fs.readFileSync(file.abs));
  return fs.readFileSync(file.abs, 'utf8');
}

// 在 Node 沙箱里加载浏览器版 ZIP 写入器。
function loadZip() {
  const sandbox = {
    Uint8Array, Uint32Array, DataView, ArrayBuffer, TextEncoder,
    Blob: class { constructor() {} }, console,
    Date, Math, String, Error
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'lib/zip.js'), 'utf8'), sandbox, { filename: 'lib/zip.js' });
  return sandbox.WTZip;
}

function verify(files) {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const names = files.map(function (f) { return f.rel; });

  if (!names.includes('manifest.json')) throw new Error('包内缺少根目录 manifest.json');
  if (names.some(function (n) { return /(^|\/)(\.tmp|tools|release)(\/|$)/.test(n); })) {
    throw new Error('发布包混入了开发目录');
  }
  if (names.some(function (n) { return /sample.*\.docx$/i.test(n); })) {
    throw new Error('发布包混入了校验用 DOCX');
  }

  const allText = files
    .filter(function (f) { return !BINARY_EXT.has(path.extname(f.abs).toLowerCase()); })
    .map(function (f) { return fs.readFileSync(f.abs, 'utf8'); })
    .join('\n');

  const oldColors = /09a85a|09A85A|128C5B|079350|f7fbf8|e8f7ef|f1faf5|d9efe3|b9d9c8|b9dcc9|f4faf6|f8fcfa/i;
  if (oldColors.test(allText)) throw new Error('发布包残留旧绿色主题');
  const oldLabels = /采集图文|合成多图文|生成长图|采集样式|查看封面|长文转图片|导出Word|导出PDF/;
  if (oldLabels.test(allText)) throw new Error('发布包残留旧功能文案');

  // 每个 HTML 引用的本地资源都必须在包内。
  files.filter(function (f) { return f.rel.endsWith('.html'); }).forEach(function (file) {
    const html = fs.readFileSync(file.abs, 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(function (m) { return m[1]; });
    refs.forEach(function (ref) {
      if (/^(https?:|#|data:)/.test(ref)) return;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file.rel), ref.split('?')[0]));
      if (!names.includes(target)) throw new Error(file.rel + ' 引用了包外资源 ' + ref);
    });
  });

  if (!manifest.description || manifest.description.indexOf('无关联') < 0) {
    throw new Error('manifest 描述缺少无关联声明');
  }
  return names;
}

try {
  const files = collect();
  const names = verify(files);
  const Zip = loadZip();
  const zip = new Zip();
  files.forEach(function (file) { zip.add(file.rel, readData(file)); });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT, Buffer.from(zip.toUint8Array()));

  console.log('发布包已生成：' + path.relative(ROOT, OUT));
  console.log('共 ' + files.length + ' 个文件：');
  console.log(names.map(function (n) { return '  - ' + n; }).join('\n'));
  console.log('\n校验通过：manifest 位于根目录，无开发目录/测试文件，无旧色与旧文案残留，资源引用完整。');
} catch (error) {
  console.error('打包失败：' + (error && error.message ? error.message : String(error)));
  process.exit(1);
}
