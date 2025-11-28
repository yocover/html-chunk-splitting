# HTML 分页工具

一个用于将网页内容按 PDF 页数拆分成多个独立的 HTML 和 PDF 文件的工具。支持批量处理、并发执行、自动缩放等功能。

## ✨ 功能特性

- 📄 **智能分页**：根据 PDF 页数自动拆分 HTML 内容
- 🎯 **精准定位**：基于元素位置信息进行精确拆分
- 📦 **批量处理**：支持批量处理多个网址
- ⚡ **并发执行**：支持多线程并发处理，大幅提升处理速度
- 🔄 **自动缩放**：自动缩放多页 PDF 为单页，确保内容完整
- 💾 **完整下载**：优先使用 single-file 工具下载完整网页（包含所有资源）
- 📊 **性能统计**：自动统计处理时间和文件数量
- 🎨 **样式保留**：完整保留原始网页的 CSS 样式

## 📋 前置要求

- Node.js >= 20.18.0
- npm 或 pnpm

## 🚀 安装

1. 克隆或下载项目
```bash
git clone <repository-url>
cd html-splitting-tool
```

2. 安装依赖
```bash
npm install
# 或
pnpm install
```

3. 安装浏览器（如果需要）
```bash
npm run install-browser
```

## 📖 使用方法

### 基本用法

1. 创建 URL 列表文件（例如 `urls.txt`），每行一个网址：
```
https://www.example.com
https://www.another-site.com
```

2. 运行程序：
```bash
node main.js urls.txt
```

### 并发执行

指定并发数（例如 3 个并发）：
```bash
node main.js urls.txt 3
```

### 参数说明

- 第一个参数：URL 列表文件路径（默认：`urls.txt`）
- 第二个参数：并发数（默认：`1`，顺序执行）

## 📁 项目结构

```
html-splitting-tool/
├── src/                      # 源代码目录
│   ├── main.js              # 主入口文件
│   ├── config.js            # 配置常量（A4尺寸、边距等）
│   ├── timer.js             # 计时器和统计工具类
│   ├── generate-pdf.js      # PDF 批量生成器
│   ├── html-downloader.js   # HTML 下载工具（支持 single-file）
│   ├── pdf-utils.js         # PDF 工具函数
│   ├── element-extractor.js # 元素位置提取模块
│   ├── html-splitter.js     # HTML 拆分算法模块
│   ├── html-generator.js    # HTML 页面生成模块
│   ├── css-generator.js     # CSS 文件生成模块
│   ├── pdf-generator.js     # PDF 生成模块（带自动缩放）
│   └── page-processor.js    # 页面处理模块
├── output/                   # 输出目录
│   └── [网站目录]/
│       ├── page.pdf         # 原始 PDF
│       ├── page_full.html   # 完整 HTML
│       ├── html_pages/      # 第一阶段生成的页面
│       └── final_pages/     # 最终单页 HTML/PDF
├── main.js                   # 入口文件（调用 src/main.js）
├── urls.txt                  # URL 列表文件示例
└── package.json
```

## 🔧 核心模块说明

### config.js
配置常量，包括：
- A4 纸张尺寸
- 页边距设置
- 像素转换比例

### timer.js
计时器和统计工具类：
- `start()` - 开始计时
- `end()` - 结束计时
- `printReport(outputDir)` - 打印统计报告

### generate-pdf.js
批量 PDF 生成器，管理 Puppeteer 浏览器实例。

### html-downloader.js
HTML 下载工具：
- 优先使用 single-file CLI 下载完整网页
- 失败时自动回退到 Puppeteer 方式
- 支持 BrowserContext（并发模式）

### pdf-utils.js
PDF 工具函数：
- `getPdfPageCount()` - 获取 PDF 页数
- `isPdfPageBlank()` - 检测空白页

### element-extractor.js
元素位置提取：
- 获取页面中所有元素的位置信息
- 支持图片、文本、容器等元素

### html-splitter.js
HTML 拆分算法：
- 根据 PDF 页数拆分 HTML 元素
- 移除重复的祖先元素

### html-generator.js
HTML 页面生成：
- 基于元素位置信息重建 HTML 结构
- 内联 CSS 样式，避免 CORS 问题

### pdf-generator.js
PDF 生成模块：
- 为 HTML 生成对应的 PDF
- 自动缩放多页 PDF 为单页
- 支持 BrowserContext（并发模式）

### page-processor.js
页面处理模块：
- 处理 html_pages 文件夹
- 只保留单页 PDF 到 final_pages

## ⚙️ 工作流程

1. **下载网页**：使用 single-file 或 Puppeteer 下载完整 HTML
2. **生成初始 PDF**：使用 Puppeteer 生成原始 PDF
3. **提取元素位置**：在浏览器中加载 HTML，提取所有元素的位置信息
4. **拆分元素**：根据 PDF 页数将元素拆分到不同页面
5. **生成 HTML 页面**：为每页生成独立的 HTML 文件
6. **生成 PDF**：为每个 HTML 生成对应的 PDF（自动缩放）
7. **筛选单页 PDF**：只保留单页 PDF 到 final_pages 目录

## 🎯 性能优化

### 并发执行

使用 BrowserContext 实现真正的并发处理：
- 每个 worker 使用独立的 BrowserContext
- 避免资源竞争，提升处理速度
- 支持动态超时调整

### 自动缩放

自动将多页 PDF 缩放为单页：
- 缩放范围：50% - 90%
- 智能查找最佳缩放比例
- 最多尝试 8 次

## 📊 统计报告

程序运行完成后会自动显示统计信息：

```
============================================================
📊 任务完成统计
============================================================
⏰ 开始时间: 2025/11/28 xx:xx:xx
⏰ 结束时间: 2025/11/28 xx:xx:xx
⏱️  总耗时: x 分钟 xx 秒 (x 毫秒)
📄 最终生成的 HTML 文件数: x 个
📄 最终生成的 PDF 文件数: x 个
📦 最终生成的文件总数: x 个
⚡ 平均每个文件耗时: x 秒 (x 分钟)
📈 处理速度: x 个文件/分钟 (x 个文件/小时)
============================================================
```

## 🔍 常见问题

### Q: 如何处理超时问题？

A: 程序已根据并发数自动调整超时时间：
- 顺序执行：5 分钟超时
- 并发执行：10 分钟超时

### Q: 为什么生成的 HTML 没有样式？

A: 程序会自动内联 CSS 样式，避免 CORS 问题。如果样式缺失，可能是：
- 原始网页使用了外部字体（需要下载）
- CSS 文件路径不正确

### Q: 如何提高处理速度？

A: 
1. 增加并发数（例如：`node main.js urls.txt 5`）
2. 确保网络连接稳定
3. 使用 single-file 工具（会自动尝试）

### Q: single-file 工具未安装怎么办？

A: 程序会自动回退到 Puppeteer 方式，无需手动安装。如果需要使用 single-file：
```bash
npm install -g single-file-cli
```

## 📝 依赖说明

- **puppeteer**: 浏览器自动化，用于生成 PDF 和提取元素位置
- **jsdom**: HTML 解析和操作
- **pdf-lib**: PDF 操作（页数统计等）
- **pdfjs-dist**: PDF.js 库，用于 PDF 解析
- **single-file-cli**: 完整网页下载工具（可选）

## 📄 许可证

MIT

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

## 📧 联系方式

如有问题或建议，请提交 Issue。