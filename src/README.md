# 模块化代码结构

## 文件结构

```
final/
├── config.js              # 配置常量（A4尺寸、边距等）
├── pdf-utils.js           # PDF 工具函数（获取页数、删除页面、检测空白页等）
├── element-extractor.js   # 元素位置提取模块
├── html-splitter.js       # HTML 拆分算法模块
├── html-generator.js      # HTML 页面生成模块
├── css-generator.js       # CSS 文件生成模块
├── pdf-generator.js       # PDF 生成模块（带自动缩放功能）
├── page-processor.js      # 页面处理模块（第二阶段处理）
├── main.js                # 主入口文件
└── index.js               # 模块导出入口
```

## 模块说明

### config.js
- 导出所有配置常量（A4尺寸、边距、像素转换等）

### pdf-utils.js
- `getPdfPageCount(pdfPath)` - 获取 PDF 页数
- `removePdfPage(pdfPath, pageNum, outputPath)` - 删除 PDF 指定页面
- `isPdfPageBlank(pdfPath, pageNum)` - 检测 PDF 页面是否是空白页
- `extractTextFromPdf(pdfPath)` - 提取 PDF 文本内容

### element-extractor.js
- `getElementPositions(page)` - 获取页面中所有元素的位置信息

### html-splitter.js
- `splitElementsByPageHeight(elementsInfo, pdfPageCount)` - 根据PDF页数拆分HTML元素
- `removeAncestorDuplicates(elements)` - 移除祖先重复元素

### html-generator.js
- `generatePreciseHtmlPages(pageData, originalHtml, page, cssFilePath)` - 生成精准的HTML页面

### css-generator.js
- `generateSharedCssFile(allStyles, outputDir)` - 生成共享的 CSS 文件

### pdf-generator.js
- `generatePdfForHtml(options)` - 为 HTML 生成对应的 PDF（带自动缩放功能）

### page-processor.js
- `processToFinalPages(options)` - 处理 html_pages 文件夹，只保留单页 PDF

### main.js
- 主入口文件，包含 worker 函数和主流程

## 使用方法

### 方式1：直接运行主入口
```bash
node main.js urls.txt 5
```

### 方式2：使用 final/main.js
```bash
node final/main.js urls.txt 5
```

### 方式3：在代码中导入模块
```javascript
const { 
  getPdfPageCount, 
  getElementPositions,
  splitElementsByPageHeight,
  generatePreciseHtmlPages,
  generateSharedCssFile,
  generatePdfForHtml,
  processToFinalPages
} = require('./final');

// 使用各个模块...
```

## 优势

1. **模块化**：代码按功能拆分，易于维护
2. **可复用**：各个模块可以独立使用
3. **易测试**：每个模块可以单独测试
4. **清晰结构**：代码组织更清晰，易于理解

