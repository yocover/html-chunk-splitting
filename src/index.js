/**
 * 模块导出入口
 * 导出所有功能模块，方便外部使用
 */

const config = require('./config');
const pdfUtils = require('./pdf-utils');
const elementExtractor = require('./element-extractor');
const htmlSplitter = require('./html-splitter');
const htmlGenerator = require('./html-generator');
const cssGenerator = require('./css-generator');
const pdfGenerator = require('./pdf-generator');
const pageProcessor = require('./page-processor');

module.exports = {
  // 配置
  config,
  
  // PDF 工具函数
  pdfUtils,
  
  // 元素提取
  elementExtractor,
  
  // HTML 拆分
  htmlSplitter,
  
  // HTML 生成
  htmlGenerator,
  
  // CSS 生成
  cssGenerator,
  
  // PDF 生成
  pdfGenerator,
  
  // 页面处理
  pageProcessor,
  
  // 便捷导出（直接导出函数）
  ...pdfUtils,
  ...elementExtractor,
  ...htmlSplitter,
  ...htmlGenerator,
  ...cssGenerator,
  ...pdfGenerator,
  ...pageProcessor
};

