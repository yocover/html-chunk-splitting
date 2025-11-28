/**
 * PDF 生成模块（带自动缩放功能）
 */

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { getPdfPageCount } = require('./pdf-utils');

/**
 * 为 HTML 生成对应的 PDF（带自动缩放功能）
 * 如果生成的 PDF 超过一页，会自动缩放内容使其变为一页
 * @param {Object} options - 处理选项
 * @param {string} options.htmlPath - HTML 文件路径
 * @param {string} options.pdfPath - PDF 文件路径
 * @param {string} options.htmlContent - HTML 内容
 * @param {Object} options.browser - Puppeteer 浏览器实例
 * @param {Object} options.browserContext - Puppeteer BrowserContext 实例（可选，用于并发）
 * @param {Object} options.pdfGenerator - PDF 生成器实例
 * @param {string} options.cssFilePath - CSS 文件路径
 * @returns {Promise<number>} PDF 页数
 */
async function generatePdfForHtml(options) {
  const {
    htmlPath,
    pdfPath,
    htmlContent,
    browser,
    browserContext,
    pdfGenerator,
    cssFilePath
  } = options;

  const fileName = path.basename(htmlPath);
  console.log(`  📄 生成 PDF: ${fileName}`);

  // 如果 PDF 已存在，直接返回页数
  if (fs.existsSync(pdfPath)) {
    return await getPdfPageCount(pdfPath);
  }

  // 如果提供了 browserContext，使用它创建 page（用于并发）；否则使用 browser
  const pdfPage = browserContext 
    ? await browserContext.newPage() 
    : await browser.newPage();
  // 增加超时时间，应对多线程并发时的资源竞争
  await pdfPage.setDefaultTimeout(300000); // 5 分钟
  
  try {
    await pdfPage.setViewport({
      width: Math.round(config.A4_WIDTH_MM * config.MM_TO_PX),
      height: Math.round(config.CONTENT_HEIGHT_MM * config.MM_TO_PX)
    });
    
    // 为 PDF 生成准备 HTML：将外部 CSS 内联
    let htmlForPdf = htmlContent;
    if (cssFilePath && fs.existsSync(cssFilePath)) {
      const cssContent = fs.readFileSync(cssFilePath, 'utf-8');
      const linkPattern = /<link[^>]*rel\s*=\s*["']stylesheet["'][^>]*href\s*=\s*["'][^"']*styles\.css["'][^>]*>/gi;
      htmlForPdf = htmlForPdf.replace(linkPattern, `<style>${cssContent}</style>`);
      
      if (!htmlForPdf.includes(cssContent)) {
        htmlForPdf = htmlForPdf.replace(
          /<\/head>/i,
          `<style>${cssContent}</style></head>`
        );
      }
    }
    
    // 先加载一次 HTML 内容（只加载一次）
    await pdfPage.setContent(htmlForPdf, { 
      waitUntil: 'domcontentloaded', // 使用 domcontentloaded 而不是 networkidle0，更快
      timeout: 300000 // 增加到 5 分钟（300秒），应对多线程并发
    });
    
    // 处理图片（只处理一次）
    await pdfPage.evaluate(() => {
      document.querySelectorAll('img[data-src]').forEach(img => { 
        img.src = img.dataset.src; 
      });
      document.querySelectorAll('img[data-srcset]').forEach(img => { 
        img.srcset = img.dataset.srcset; 
      });
    });
    
    // 等待图片加载（只等待一次）
    await pdfPage.evaluate(async () => {
      const imgs = Array.from(document.images);
      await Promise.all(imgs.map(img => {
        if (img.complete && img.naturalWidth > 0) {
          return Promise.resolve();
        }
        return new Promise(resolve => {
          const timeout = setTimeout(() => {
            resolve();
          }, 5000); // 减少图片加载超时时间到 5 秒
          img.addEventListener('load', () => { 
            clearTimeout(timeout); 
            resolve(); 
          });
          img.addEventListener('error', () => { 
            clearTimeout(timeout); 
            resolve(); 
          });
        });
      }));
    });
    
    // 等待字体加载（只等待一次）
    try {
      await pdfPage.evaluate(() => {
        return document.fonts.ready;
      });
    } catch (fontErr) {
      // 忽略字体加载错误
    }
    
    // 辅助函数：应用缩放并生成 PDF（不需要重新加载 HTML）
    const generatePdfWithScale = async (scale, isFirstTime = false) => {
      // 只在第一次需要等待，后续直接应用缩放
      if (isFirstTime) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      } else {
        // 后续尝试：只修改缩放比例，不需要重新加载
        await pdfPage.evaluate((scaleValue) => {
          // 在 body 上应用缩放，这样整个页面都会缩放
          // 使用 CSS zoom 属性（Chrome/Edge 支持，最简单）
          document.body.style.zoom = scaleValue;
          
          // 备用方案：如果 zoom 不支持，使用 transform scale
          if (!document.body.style.zoom) {
            document.body.style.transform = `scale(${scaleValue})`;
            document.body.style.transformOrigin = 'top left';
            // 调整 body 尺寸以适应缩放
            const bodyRect = document.body.getBoundingClientRect();
            document.body.style.width = `${bodyRect.width / scaleValue}px`;
            document.body.style.height = `${bodyRect.height / scaleValue}px`;
          }
          
          // 确保 html 和 body 的尺寸正确
          document.documentElement.style.width = '100%';
          document.documentElement.style.height = '100%';
          document.documentElement.style.margin = '0';
          document.documentElement.style.padding = '0';
        }, scale);
        
        // 等待缩放生效
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      
      // 生成 PDF
      await pdfGenerator.generatePdfFromPage(pdfPage, pdfPath);
      
      // 检查页数
      return await getPdfPageCount(pdfPath);
    };
    
    // 第一次尝试：不缩放（100%）
    let pdfPageCount = await generatePdfWithScale(1.0, true);
    console.log(`  📊 初始 PDF 页数: ${pdfPageCount}`);
    
    // 如果超过一页，尝试缩放
    if (pdfPageCount > 1) {
      console.log(`  🔍 PDF 超过一页，尝试自动缩放...`);
      
      // 缩放范围：50% - 90%，使用二分查找找到合适的缩放比例
      let minScale = 0.5;
      let maxScale = 0.9;
      let bestScale = 1.0;
      let bestPageCount = pdfPageCount;
      const maxAttempts = 8; // 最多尝试 8 次
      let attempts = 0;
      
      // 从 90% 开始，逐步降低
      let currentScale = maxScale;
      const scaleStep = 0.05; // 每次降低 5%
      
      while (currentScale >= minScale && attempts < maxAttempts) {
        attempts++;
        console.log(`  🔄 尝试缩放比例: ${(currentScale * 100).toFixed(0)}% (尝试 ${attempts}/${maxAttempts})`);
        
        const testPageCount = await generatePdfWithScale(currentScale);
        console.log(`    → 缩放后 PDF 页数: ${testPageCount}`);
        
        if (testPageCount === 1) {
          // 找到合适的缩放比例，PDF 变为 1 页
          bestScale = currentScale;
          bestPageCount = 1;
          console.log(`  ✅ 找到合适缩放比例: ${(bestScale * 100).toFixed(0)}%，PDF 变为 1 页`);
          break;
        } else if (testPageCount < bestPageCount) {
          // 虽然还是多页，但页数减少了，记录这个更好的结果
          bestScale = currentScale;
          bestPageCount = testPageCount;
        }
        
        // 如果已经缩放到 50% 且仍然是多页，停止尝试，交给后续流程筛选
        if (currentScale <= minScale && testPageCount > 1) {
          console.log(`  ⏭️  已缩放到 50%，PDF 仍然是 ${testPageCount} 页，跳过缩放，交给后续流程筛选`);
          // 恢复到 100% 缩放，保持原始 PDF
          await generatePdfWithScale(1.0);
          pdfPageCount = await getPdfPageCount(pdfPath);
          console.log(`  ✅ PDF 已生成: ${path.basename(pdfPath)} (${pdfPageCount} 页，未缩放)`);
          return pdfPageCount;
        }
        
        // 如果页数仍然很多，降低更多
        if (testPageCount > 2) {
          currentScale -= scaleStep * 2; // 降低 10%
        } else {
          currentScale -= scaleStep; // 降低 5%
        }
      }
      
      // 如果找到了合适的缩放比例，使用它；否则使用最好的结果
      // 注意：由于每次尝试都会生成 PDF，最后一次尝试的 PDF 就是当前 PDF
      // 如果 bestScale 就是最后一次尝试的缩放比例，不需要重新生成
      let lastAttemptedScale = currentScale;
      
      if (bestPageCount === 1) {
        console.log(`  ✅ 使用缩放比例 ${(bestScale * 100).toFixed(0)}%，PDF 已优化为 1 页`);
        // 如果最佳缩放比例不是最后一次尝试的，重新生成一次
        if (Math.abs(bestScale - lastAttemptedScale) > 0.01) {
          await generatePdfWithScale(bestScale);
        }
      } else if (bestPageCount < pdfPageCount) {
        console.log(`  ⚠️  最佳缩放比例 ${(bestScale * 100).toFixed(0)}%，PDF 从 ${pdfPageCount} 页减少到 ${bestPageCount} 页`);
        // 如果最佳缩放比例不是最后一次尝试的，重新生成一次
        if (Math.abs(bestScale - lastAttemptedScale) > 0.01) {
          await generatePdfWithScale(bestScale);
        }
      } else {
        console.log(`  ⚠️  缩放未能减少页数，保持原始 PDF`);
        // 恢复到 100% 缩放
        await generatePdfWithScale(1.0);
      }
      
      pdfPageCount = await getPdfPageCount(pdfPath);
    }
    
    console.log(`  ✅ PDF 已生成: ${path.basename(pdfPath)} (${pdfPageCount} 页)`);
    return pdfPageCount;
  } finally {
    await pdfPage.close();
  }
}

module.exports = {
  generatePdfForHtml
};

