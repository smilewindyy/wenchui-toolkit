# 文萃图文工具箱

一款完全在**浏览器本地**运行的文章整理扩展：解析网页 / 微信公众号文章，合并成长文，生成长图，导出 Word / PDF。无需登录、无需付费、不上传任何内容。

> 本项目与「壹伴」及微信、腾讯等任何平台无关联、无授权、无背书关系。使用前请阅读[隐私政策](docs/privacy.html)与[免责声明](docs/disclaimer.html)。

## 功能

| 功能 | 说明 |
| --- | --- |
| 正文采集 | 提取当前网页 / 公众号文章的标题、作者、正文块、图片、封面与排版样式 |
| 多文合稿 | 勾选多篇采集文章，自动合并成带目录的长文，可在线编辑 |
| 长图生成 | Canvas 本地排版，输出高清 PNG |
| 分段长图 | 超长文章切成多张适读图片，打包 ZIP |
| Word 导出 | 生成 `.docx`，保留标题层级、行内样式与嵌入图片 |
| PDF 导出 | 打开打印预览页，用浏览器「另存为 PDF」 |
| 样式提取 | 读取正文字体、字号、行高、配色并复制到剪贴板 |
| 封面提取 | 提取 `og:image` 或正文首图 |
| 偏好设置 | 长图宽度、是否包含正文图片 |

所有处理都在你的浏览器内完成。采集库、草稿与偏好保存在本机 `chrome.storage.local`，不含后端服务器。

## 安装

支持 Edge 与 Chrome（MV3）。

1. 打开 `edge://extensions`（Chrome 为 `chrome://extensions`）
2. 开启左下角「开发者模式」
3. 点「加载解压缩的扩展」，选择本仓库根目录（含 `manifest.json` 的那一层）
4. 打开任意网页或公众号文章，刷新一次，点工具栏图标即可

也可以直接下载 `release/` 下的 ZIP，解压后按上面步骤加载。

## 仓库结构

```
wechat-article-toolkit/
├── manifest.json            # MV3 配置
├── background/              # service worker：图片代理、采集库、导出载荷
├── content/                 # 页面解析脚本
├── popup/                   # 弹窗九宫格界面
├── draft/                   # 多文合稿工作台
├── export/                  # 长图 / PDF 预览与下载页
├── lib/                     # 本地依赖：ZIP、DOCX、Canvas 排版、消息客户端
├── icons/                   # 扩展图标
├── docs/                    # 隐私政策、免责声明、GitHub Pages 主页、商店文案
├── tools/                   # 校验 / 打包 / 图标生成脚本（不进发布包）
└── release/                 # 生成的商店发布 ZIP
```

## 开发与校验

无第三方依赖，只需 Node.js 与 Python（DOCX 结构校验用）。

```bash
node tools/validate.js     # 静态校验 + DOCX 结构验证
node tools/package.js      # 生成 release/wenchui-toolkit-v1.0.1.zip
python tools/make-icons.py # 按主题色重新生成图标
```

`tools/package.js` 采用白名单打包：只包含运行时必需目录，排除 `tools/`、测试 DOCX 与开发笔记，并校验 manifest 在包根、无旧主题色/旧文案残留、HTML 引用完整。

GitHub Actions 在每次 push / PR 时自动跑上面的校验与打包，并把 ZIP 作为 artifact 上传。

## 发布

- **Edge 加载项商店**：免费注册上架。商店后台的「隐私政策 URL」填 `docs/privacy.html` 的公开地址（见下）。
- **GitHub 备用发布**：本仓库启用 GitHub Pages（Settings → Pages → Source 选 `main` 分支 `/docs` 目录），即可得到一个公开站点：
  - 主页：`https://smilewindyy.github.io/wenchui-toolkit/`
  - 隐私政策：`https://smilewindyy.github.io/wenchui-toolkit/privacy.html`
  - 免责声明：`https://smilewindyy.github.io/wenchui-toolkit/disclaimer.html`

把这个隐私政策 URL 填进商店后台即可。用户也可从 Pages 主页下载 ZIP 自行加载，作为商店之外的备用分发入口。详见 [商店提交文案](docs/商店提交文案.md)。

## 已知边界

- PDF 走浏览器打印对话框，需选择「另存为 PDF」。
- 单张长图受浏览器画布上限约束，超长文章会提示改用分段图片。
- 图片读取受目标站点策略影响，失败时以原图链接占位，不影响其余内容导出。
- Canvas 长图还原块级颜色与背景，不逐字渲染行内高亮；PDF / Word 保留行内样式。

## 许可与商用

个人使用、学习与研究免费。商业用途（包括但不限于二次分发、集成进付费产品、以本工具为主体的收费服务）需事先获得作者授权。详见 [LICENSE](LICENSE)。

如果你只是想用免费版 + 自愿捐赠，无需任何授权。
