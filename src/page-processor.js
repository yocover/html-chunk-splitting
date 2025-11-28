/**
 * 页面处理模块
 */

const fs = require('fs');
const path = require('path');
const { getPdfPageCount, removePdfPage, isPdfPageBlank } = require('./pdf-utils');

/**
 * 第二阶段：处理 html_pages 文件夹中的 HTML 和 PDF
 * 只复制单页 PDF 到 final_pages 文件夹，命名从 001 开始
 * html_pages 中的文件保留不删除
 * 同时复制 styles.css 到 final_pages
 * @param {Object} options - 处理选项
 * @param {string} options.htmlPagesDir - HTML 页面目录（第一阶段输出）
 * @param {string} options.finalPagesDir - 最终页面目录（第二阶段输出）
 * @returns {Promise<void>}
 */
async function processToFinalPages(options) {
  const {
    htmlPagesDir,
    finalPagesDir
  } = options;

  console.log(`  🔄 第二阶段：处理 html_pages 文件夹，复制单页 PDF 到 final_pages...`);
  
  // 确保 final_pages 目录存在
  if (!fs.existsSync(finalPagesDir)) {
    fs.mkdirSync(finalPagesDir, { recursive: true });
  }

  // 复制 styles.css 到 final_pages
  const cssFilePath = path.join(htmlPagesDir, 'styles.css');
  const finalCssPath = path.join(finalPagesDir, 'styles.css');
  if (fs.existsSync(cssFilePath)) {
    fs.copyFileSync(cssFilePath, finalCssPath);
    console.log(`  ✅ 已复制 styles.css 到 final_pages`);
  } else {
    console.log(`  ⚠️  styles.css 文件不存在，跳过复制`);
  }

  // 获取 html_pages 目录中的所有 HTML 文件（排除临时文件）
  const htmlFiles = fs.readdirSync(htmlPagesDir)
    .filter(f => f.endsWith('.html') && !f.startsWith('temp_') && !f.startsWith('.'))
    .sort(); // 按文件名排序

  if (htmlFiles.length === 0) {
    console.log(`  ⚠️  html_pages 目录中没有找到 HTML 文件`);
    return;
  }

  console.log(`  📋 找到 ${htmlFiles.length} 个 HTML 文件需要处理`);

  // 用于跟踪最终页面的编号
  let finalPageIndex = 1;
  let skippedCount = 0;
  let keptCount = 0;

  // 处理每个 HTML 文件
  for (const htmlFile of htmlFiles) {
    const htmlPath = path.join(htmlPagesDir, htmlFile);
    const pdfPath = path.join(htmlPagesDir, htmlFile.replace('.html', '.pdf'));
    const fileName = path.basename(htmlPath);
    
    try {
      // 检查 PDF 是否存在
      if (!fs.existsSync(pdfPath)) {
        console.log(`  ⚠️  PDF 文件不存在，跳过: ${fileName}`);
        continue;
      }

      // 获取 PDF 页数
      const pdfPageCount = await getPdfPageCount(pdfPath);
      console.log(`  📊 ${fileName}: PDF 页数 = ${pdfPageCount}`);

      // 如果 PDF 页数大于 2，跳过（不处理）
      if (pdfPageCount > 2) {
        console.log(`  ⏭️  跳过文件（PDF 页数 ${pdfPageCount} > 2）: ${fileName}`);
        skippedCount++;
        continue;
      }

      // 如果 PDF 只有 1 页，直接复制到 final_pages
      if (pdfPageCount === 1) {
        const finalPageNum = String(finalPageIndex).padStart(3, '0');
        const finalHtmlPath = path.join(finalPagesDir, `page_${finalPageNum}.html`);
        const finalPdfPath = path.join(finalPagesDir, `page_${finalPageNum}.pdf`);

        // 复制 HTML 和 PDF 到 final_pages
        fs.copyFileSync(htmlPath, finalHtmlPath);
        fs.copyFileSync(pdfPath, finalPdfPath);

        console.log(`  ✅ 单页 PDF，已保存到 final_pages: page_${finalPageNum}`);
        finalPageIndex++;
        keptCount++;
        continue;
      }

      // 如果 PDF 有 2 页，检查第 2 页是否是空白页
      if (pdfPageCount === 2) {
        console.log(`  🔍 检测到 2 页 PDF，检查第 2 页是否是空白页...`);
        const isSecondPageBlank = await isPdfPageBlank(pdfPath, 2);
        
        if (isSecondPageBlank) {
          console.log(`  ✅ 第 2 页是空白页，删除第 2 页后保存...`);
          
          // 创建临时文件用于保存删除第 2 页后的 PDF
          const tempPdfPath = path.join(htmlPagesDir, `temp_${Date.now()}_${htmlFile.replace('.html', '.pdf')}`);
          
          // 删除第 2 页
          await removePdfPage(pdfPath, 2, tempPdfPath);
          
          // 验证删除后的 PDF 页数
          const newPdfPageCount = await getPdfPageCount(tempPdfPath);
          if (newPdfPageCount !== 1) {
            console.warn(`  ⚠️  删除第 2 页后，PDF 页数不是 1（实际为 ${newPdfPageCount}），跳过`);
            if (fs.existsSync(tempPdfPath)) {
              fs.unlinkSync(tempPdfPath);
            }
            skippedCount++;
            continue;
          }
          
          // 保存到 final_pages
          const finalPageNum = String(finalPageIndex).padStart(3, '0');
          const finalHtmlPath = path.join(finalPagesDir, `page_${finalPageNum}.html`);
          const finalPdfPath = path.join(finalPagesDir, `page_${finalPageNum}.pdf`);

          // 复制 HTML 和修改后的 PDF 到 final_pages
          fs.copyFileSync(htmlPath, finalHtmlPath);
          fs.copyFileSync(tempPdfPath, finalPdfPath);
          
          // 清理临时文件
          if (fs.existsSync(tempPdfPath)) {
            fs.unlinkSync(tempPdfPath);
          }

          console.log(`  ✅ 已删除空白第 2 页，保存到 final_pages: page_${finalPageNum}`);
          finalPageIndex++;
          keptCount++;
        } else {
          console.log(`  ⏭️  第 2 页不是空白页，跳过: ${fileName}`);
          skippedCount++;
        }
      }
    } catch (err) {
      console.error(`  ❌ 处理失败 (${fileName}): ${err.message}`);
      // 单个文件失败不影响其他文件，继续处理
    }
  }

  console.log(`  ✅ 第二阶段完成：复制 ${keptCount} 个单页 PDF 到 final_pages，跳过 ${skippedCount} 个多页 PDF`);
}

module.exports = {
  processToFinalPages
};

