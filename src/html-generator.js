/**
 * HTML 页面生成模块
 */

const path = require('path');
const { JSDOM } = require('jsdom');
const config = require('./config');

/**
 * 为每个页面生成HTML（精准拆分算法）
 * 基于元素位置信息重建HTML结构
 * @param {Array} pageData - 页面数据
 * @param {string} originalHtml - 原始 HTML
 * @param {Object} page - Puppeteer 页面对象
 * @param {string} cssFilePath - CSS 文件路径（可选，如果提供则使用外部 CSS）
 * @returns {Promise<Array>} HTML 页面数组
 */
async function generatePreciseHtmlPages(pageData, originalHtml, page, cssFilePath = null) {
  console.log(`  🏗️  开始生成 ${pageData.length} 个HTML页面...`);

  // 获取完整样式
  const allStyles = await page.evaluate(() => {
    const styles = Array.from(document.styleSheets)
      .map(sheet => {
        try {
          return Array.from(sheet.cssRules || [])
            .map(rule => rule.cssText)
            .join('\n');
        } catch (e) {
          return '';
        }
      })
      .join('\n');

    const inlineStyles = Array.from(document.querySelectorAll('style'))
      .map(style => style.textContent)
      .join('\n');

    return styles + '\n' + inlineStyles;
  });

  const originalDom = new JSDOM(originalHtml);
  const originalDocument = originalDom.window.document;

  const htmlPages = [];

  for (const pageInfo of pageData) {
    console.log(`  📄 生成第 ${pageInfo.pageNum} 页 HTML...`);

    // 创建新的HTML文档
    const pageDom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>');
    const pageDocument = pageDom.window.document;

    // 复制head内容（meta, link等，但跳过script和style）
    const originalHead = originalDocument.head;
    for (const child of Array.from(originalHead.children)) {
      if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE') {
        continue;
      }
      try {
        const cloned = child.cloneNode(true);
        pageDocument.head.appendChild(cloned);
      } catch (e) {
        // 忽略无法克隆的元素
      }
    }

    // 创建页面容器
    const container = pageDocument.createElement('div');
    container.className = 'precise-page-container';
    container.setAttribute('data-page-num', pageInfo.pageNum);
    container.setAttribute('data-page-start-y', pageInfo.pageStartY.toFixed(2));
    container.setAttribute('data-page-end-y', pageInfo.pageEndY.toFixed(2));

    // 设置容器样式：使用 min-height 而不是固定 height，允许内容自然扩展
    // 不使用 overflow: hidden，让内容可以扩展，通过缩放来处理多页问题
    // 去掉 border，背景色统一为白色
    container.style.cssText = `
      width: ${config.A4_WIDTH_MM}mm;
      min-height: ${config.CONTENT_HEIGHT_MM}mm;
      margin: 0 auto;
      padding: 0;
      box-sizing: border-box;
      background: white;
      position: relative;
      overflow: visible;
      border: none;
    `;

    // 创建内容区域
    const contentArea = pageDocument.createElement('div');
    contentArea.className = 'precise-content-area';
    contentArea.style.cssText = `
      position: relative;
      width: 100%;
      min-height: 100%;
      overflow: visible;
      background: white;
    `;

    // 添加每个元素到页面，使用 Set 去重
    let addedElementCount = 0;
    const addedElementIds = new Set();
    
    for (const elementInfo of pageInfo.elements) {
      // 跳过重复的元素
      if (addedElementIds.has(elementInfo.uniqueId)) {
        continue;
      }
      
      try {
        // 使用outerHTML重建元素
        const tempDiv = pageDocument.createElement('div');
        tempDiv.innerHTML = elementInfo.outerHTML;
        const recreatedElement = tempDiv.firstElementChild;

        if (recreatedElement) {
          // 对于图片元素，确保 src 属性正确
          if (elementInfo.isMediaElement && recreatedElement.tagName === 'IMG') {
            const img = recreatedElement;
            // 优先使用保存的图片属性
            if (elementInfo.imgAttributes) {
              const attrs = elementInfo.imgAttributes;
              if (attrs.src) img.src = attrs.src;
              if (attrs.srcset) img.srcset = attrs.srcset;
              if (attrs.dataSrc && !img.src) img.src = attrs.dataSrc;
              if (attrs.dataSrcset && !img.srcset) img.srcset = attrs.dataSrcset;
              if (attrs.alt) img.alt = attrs.alt;
              if (attrs.loading) img.loading = attrs.loading;
            }
            
            // 如果还是没有 src，尝试从原始文档中查找
            if (!img.src || img.src === '' || img.src === 'undefined') {
              let originalImg = null;
              if (elementInfo.id) {
                originalImg = originalDocument.getElementById(elementInfo.id);
              }
              if (!originalImg && elementInfo.className) {
                const candidates = originalDocument.querySelectorAll(`img.${elementInfo.className.split(' ')[0]}`);
                for (const candidate of candidates) {
                  const candidateRect = candidate.getBoundingClientRect();
                  if (Math.abs(candidateRect.top - elementInfo.originalTop) < 10) {
                    originalImg = candidate;
                    break;
                  }
                }
              }
              
              if (originalImg) {
                img.src = originalImg.src || originalImg.dataset.src || '';
                if (originalImg.srcset) img.srcset = originalImg.srcset;
              } else {
                // 最后尝试从 outerHTML 中提取
                const srcMatch = elementInfo.outerHTML.match(/src=["']([^"']+)["']/);
                const dataSrcMatch = elementInfo.outerHTML.match(/data-src=["']([^"']+)["']/);
                if (srcMatch) {
                  img.src = srcMatch[1];
                } else if (dataSrcMatch) {
                  img.src = dataSrcMatch[1];
                }
              }
            }
          }

          // 设置元素的绝对定位，保持原有布局
          const elementWrapper = pageDocument.createElement('div');
          elementWrapper.className = 'precise-element-wrapper';
          elementWrapper.setAttribute('data-element-id', elementInfo.uniqueId);
          
          // 限制元素宽度，但允许高度扩展（通过缩放来处理多页问题）
          const containerWidthPx = config.A4_WIDTH_MM * config.MM_TO_PX;
          const constrainedWidth = Math.min(elementInfo.width, containerWidthPx);
          
          elementWrapper.style.cssText = `
            position: absolute;
            top: ${elementInfo.adjustedTop}px;
            left: ${elementInfo.left}px;
            width: ${constrainedWidth}px;
            height: ${elementInfo.height}px;
            z-index: ${elementInfo.zIndex || 'auto'};
            max-width: ${containerWidthPx}px;
          `;

          // 重置元素本身的定位，让它在wrapper中正常显示
          if (recreatedElement.style) {
            recreatedElement.style.position = 'static';
            recreatedElement.style.top = 'auto';
            recreatedElement.style.left = 'auto';
            recreatedElement.style.width = '100%';
            recreatedElement.style.height = '100%';
          }

          elementWrapper.appendChild(recreatedElement);
          contentArea.appendChild(elementWrapper);
          addedElementIds.add(elementInfo.uniqueId);
          addedElementCount++;
        }
      } catch (e) {
        console.warn(`    ⚠️  无法添加元素: ${e.message}`);
      }
    }

    container.appendChild(contentArea);
    pageDocument.body.appendChild(container);

    // 如果提供了 CSS 文件路径，使用外部 CSS 文件；否则内联样式
    if (cssFilePath) {
      // 使用外部 CSS 文件
      const linkEl = pageDocument.createElement('link');
      linkEl.rel = 'stylesheet';
      linkEl.type = 'text/css';
      // 使用相对路径，确保文件名包含 .css 扩展名
      const cssFileName = path.basename(cssFilePath);
      linkEl.href = cssFileName; // 使用相对路径，例如 'styles.css'
      pageDocument.head.appendChild(linkEl);
    } else {
      // 内联样式（向后兼容）
      const styleEl = pageDocument.createElement('style');
      styleEl.textContent = `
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
          box-shadow: 0 4px 8px rgba(0,0,0,0.1);
          margin: 20px auto;
          border: none;
          background: white;
        }
        .precise-content-area {
          background: white;
        }
        .precise-element-wrapper {
          overflow: visible;
          max-width: 100%;
        }
        ${allStyles}
        @media print {
          body { 
            background: white !important; 
            padding: 0; 
          }
          html {
            background: white !important;
          }
          .precise-page-container {
            box-shadow: none;
            margin: 0;
            border: none !important;
            background: white !important;
          }
          .precise-content-area {
            background: white !important;
          }
          @page {
            size: A4;
            margin: ${config.MARGIN_TOP_MM}mm 0 ${config.MARGIN_BOTTOM_MM}mm 0;
          }
        }
      `;
      pageDocument.head.appendChild(styleEl);
    }

    const pageHtml = '<!DOCTYPE html>\n' + pageDocument.documentElement.outerHTML;

    htmlPages.push({
      pageNum: pageInfo.pageNum,
      html: pageHtml,
      elementCount: addedElementCount,
      originalElementCount: pageInfo.elements.length
    });

    console.log(`    ✅ 第 ${pageInfo.pageNum} 页生成完成，添加了 ${addedElementCount}/${pageInfo.elements.length} 个元素`);
  }

  return htmlPages;
}

module.exports = {
  generatePreciseHtmlPages
};

