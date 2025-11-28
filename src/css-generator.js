/**
 * CSS 文件生成模块
 */

const fs = require('fs');
const path = require('path');
const config = require('./config');

/**
 * 生成共享的 CSS 文件
 * @param {string} allStyles - 所有样式内容
 * @param {string} outputDir - 输出目录
 * @returns {string} CSS 文件路径
 */
function generateSharedCssFile(allStyles, outputDir) {
  const cssContent = `
/* 共享样式文件 - 所有 HTML 页面共用 */
* {
  box-sizing: border-box;
}
html, body {
  margin: 0;
  padding: 20px;
  background: #f5f5f5;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}
.precise-page-container {
  width: ${config.A4_WIDTH_MM}mm;
  min-height: ${config.CONTENT_HEIGHT_MM}mm;
  margin: 20px auto;
  padding: 0;
  box-sizing: border-box;
  background: white;
  position: relative;
  overflow: visible;
  border: none;
  box-shadow: 0 4px 8px rgba(0,0,0,0.1);
  max-width: 100%;
}
.precise-content-area {
  position: relative;
  width: 100%;
  min-height: 100%;
  overflow: visible;
  max-width: 100%;
  background: white;
}
.precise-element-wrapper {
  overflow: visible;
  max-width: ${config.A4_WIDTH_MM * config.MM_TO_PX}px;
}
${allStyles}
@media print {
  html {
    background: white !important;
  }
  body { 
    background: white !important; 
    padding: 0; 
  }
  .precise-page-container {
    box-shadow: none;
    margin: 0;
    border: none !important;
    background: white !important;
    min-height: ${config.CONTENT_HEIGHT_MM}mm !important;
    height: auto !important;
    overflow: visible !important;
    page-break-after: always;
    max-width: 100% !important;
  }
  .precise-content-area {
    background: white !important;
    min-height: 100% !important;
    height: auto !important;
    overflow: visible !important;
    max-width: 100% !important;
  }
  @page {
    size: A4;
    margin: ${config.MARGIN_TOP_MM}mm 0 ${config.MARGIN_BOTTOM_MM}mm 0;
  }
}
`;

  const cssFilePath = path.join(outputDir, 'styles.css');
  fs.writeFileSync(cssFilePath, cssContent, 'utf-8');
  console.log(`  ✅ 已生成共享 CSS 文件: ${cssFilePath} (${(cssContent.length / 1024).toFixed(2)} KB)`);
  return cssFilePath;
}

module.exports = {
  generateSharedCssFile
};

