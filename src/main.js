/**
 * 主入口文件
 * 批量抓取网页 -> 保存 PDF + 使用 pdf.js 解析 PDF，为每一页生成对应的 HTML
 * 通过解析 PDF 提取文本和位置信息，然后在原始 HTML 中匹配并重建结构
 * 用法：
 *   node main.js urls.txt 5
 */

const fs = require('fs');
const path = require('path');
const BatchPdfGenerator = require('./generate-pdf');
const HtmlDownloader = require('./html-downloader');

// 导入所有模块
const config = require('./config');
const { getPdfPageCount } = require('./pdf-utils');
const { getElementPositions } = require('./element-extractor');
const { splitElementsByPageHeight } = require('./html-splitter');
const { generatePreciseHtmlPages } = require('./html-generator');
const { generateSharedCssFile } = require('./css-generator');
const { generatePdfForHtml } = require('./pdf-generator');
const { processToFinalPages } = require('./page-processor');
const TaskTimer = require('./timer');

// 读取命令行参数
const urlFile = process.argv[2] || 'urls.txt';
// 默认顺序执行（并发数为 1），避免多线程超时问题
// 如果需要并发，可以通过命令行参数指定，例如：node main.js urls.txt 3
const CONCURRENCY = parseInt(process.argv[3] || '1', 10);
const OUTPUT_DIR = path.join(process.cwd(), 'output');

if (!fs.existsSync(urlFile)) {
  console.error(`❌ 未找到 ${urlFile}，请创建文件并写入网址列表`);
  process.exit(1);
}

const urls = fs
  .readFileSync(urlFile, 'utf-8')
  .split(/\r?\n/)
  .map(u => u.trim())
  .filter(Boolean);

/**
 * 处理单个 URL 的核心逻辑（提取出来供顺序和并发使用）
 */
async function processSingleUrl(pdfGenerator, htmlDownloader, url) {
  const safeName = url.replace(/(^\w+:|^)\/\//, '').replace(/[^\w.-]/g, '_');
    const siteDir = path.join(OUTPUT_DIR, safeName);
    fs.mkdirSync(siteDir, { recursive: true });

    const pdfPath = path.join(siteDir, 'page.pdf');
    const htmlPagesDir = path.join(siteDir, 'html_pages');
    fs.mkdirSync(htmlPagesDir, { recursive: true });
    const fullHtmlPath = path.join(siteDir, 'page_full.html');

    console.log(`📥 [${new Date().toLocaleTimeString()}] 开始处理: ${url}`);

    try {
      // 第一步：使用 HtmlDownloader 下载完整的 HTML（包含所有图片和资源）
      console.log(`  📥 正在下载完整网页（包含图片）...`);
      try {
        await htmlDownloader.download(url, fullHtmlPath, pdfGenerator.browser);
      } catch (downloadError) {
        console.error(`  ❌ 下载 HTML 失败: ${downloadError.message}`);
        // 检查是否生成了 HTML 文件（即使下载失败，puppeteer 回退可能已生成）
        if (!fs.existsSync(fullHtmlPath)) {
          throw new Error(`无法下载 HTML 文件: ${downloadError.message}`);
        }
        console.log(`  ⚠️  虽然下载过程报错，但检测到 HTML 文件已存在，继续处理...`);
      }

      // 检查 HTML 文件是否存在
      if (!fs.existsSync(fullHtmlPath)) {
        throw new Error('HTML 文件不存在，无法继续处理');
      }

      // 第二步：使用 BatchPdfGenerator 的 handleSingleUrl 方法生成 PDF
      console.log(`  📄 正在使用 BatchPdfGenerator 生成 PDF（这可能需要一些时间，请耐心等待）...`);
      try {
        await pdfGenerator.handleSingleUrl(url);
        console.log(`  ✅ PDF 已生成: ${pdfPath}`);
      } catch (pdfError) {
        console.error(`  ❌ 生成 PDF 失败: ${pdfError.message}`);
        // 检查 PDF 是否已生成（可能部分成功）
        if (!fs.existsSync(pdfPath)) {
          throw new Error(`无法生成 PDF 文件: ${pdfError.message}`);
        }
        console.log(`  ⚠️  虽然 PDF 生成过程报错，但检测到 PDF 文件已存在，继续处理...`);
      }

      // 检查 PDF 文件是否存在
      if (!fs.existsSync(pdfPath)) {
        throw new Error('PDF 文件不存在，无法继续处理');
      }
      
      // 读取已下载的完整 HTML 文件（用于后续的 PDF 解析和 HTML 生成）
      console.log(`  📖 正在读取完整 HTML 文件...`);
      const fullHtml = fs.readFileSync(fullHtmlPath, 'utf-8');
      if (!fullHtml || fullHtml.length === 0) {
        throw new Error('HTML 文件为空，无法继续处理');
      }
      console.log(`  ✅ 已读取 HTML 文件 (${(fullHtml.length / 1024).toFixed(2)} KB)`);

      // 获取 PDF 页数
      const pdfPageCount = await getPdfPageCount(pdfPath);
      console.log(`  📄 PDF 共有 ${pdfPageCount} 页`);

      if (pdfPageCount === 0) {
        console.error(`  ❌ 无法读取 PDF 页数，跳过 HTML 生成`);
        return; // 返回，不继续处理
      }

      // 加载HTML到浏览器以获取元素位置信息（精准拆分算法）
      console.log(`  🌐 正在加载HTML到浏览器以获取元素位置...`);
      const tempPage = await pdfGenerator.browser.newPage();
      // 增加超时时间，应对多线程并发时的资源竞争
      await tempPage.setDefaultTimeout(300000); // 5 分钟
      // 增加超时时间，应对多线程并发时的资源竞争
      await tempPage.setContent(fullHtml, { waitUntil: 'domcontentloaded', timeout: 180000 }); // 3 分钟
      
      // 等待图片加载
      await tempPage.evaluate(async () => {
        const imgs = Array.from(document.images);
        await Promise.all(imgs.map(img => {
          if (img.complete) return Promise.resolve();
          return new Promise(resolve => {
            const timeout = setTimeout(resolve, 3000);
            img.addEventListener('load', () => { clearTimeout(timeout); resolve(); });
            img.addEventListener('error', () => { clearTimeout(timeout); resolve(); });
          });
        }));
      });

      // 步骤1: 获取元素位置信息（精准拆分算法核心）
      const elementsInfo = await getElementPositions(tempPage);

      // 步骤2: 按PDF页数拆分元素（精准拆分算法核心）
      const pageData = splitElementsByPageHeight(elementsInfo, pdfPageCount);

      // 步骤2.5: 获取样式并生成共享 CSS 文件
      const allStyles = await tempPage.evaluate(() => {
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
      
      const cssFilePath = generateSharedCssFile(allStyles, htmlPagesDir);
      
      // 验证 CSS 文件是否存在
      if (!fs.existsSync(cssFilePath)) {
        console.error(`  ❌ CSS 文件不存在: ${cssFilePath}`);
      } else {
        console.log(`  ✅ CSS 文件已生成: ${cssFilePath}`);
      }

      // 步骤3: 第一阶段 - 生成精准的HTML页面（一个 HTML 可能对应多页 PDF）
      console.log(`  📝 第一阶段：根据元素位置生成精准的 HTML 文件...`);
      const htmlPages = await generatePreciseHtmlPages(pageData, fullHtml, tempPage, cssFilePath);
      await tempPage.close();

      // 第一阶段：保存每一页的 HTML 并生成对应的 PDF（不进行递归处理）
      console.log(`  📋 第一阶段：保存 ${htmlPages.length} 个 HTML 文件到 html_pages 文件夹...`);
      
      for (const pageInfo of htmlPages) {
        const pageNumStr = String(pageInfo.pageNum).padStart(3, '0');
        const htmlPagePath = path.join(htmlPagesDir, `page_${pageNumStr}.html`);
        const pdfPagePath = path.join(htmlPagesDir, `page_${pageNumStr}.pdf`);
        
        // 保存 HTML
        fs.writeFileSync(htmlPagePath, pageInfo.html, 'utf-8');
        console.log(`  ✅ 已保存: ${htmlPagePath} (${pageInfo.elementCount} 个元素)`);
        
        // 为每个 HTML 生成对应的 PDF（第一阶段只生成，不递归处理）
        await generatePdfForHtml({
          htmlPath: htmlPagePath,
          pdfPath: pdfPagePath,
          htmlContent: pageInfo.html,
          browser: pdfGenerator.browser,
          pdfGenerator: pdfGenerator,
          cssFilePath: cssFilePath
        });
      }

      // 第二阶段：处理 html_pages 文件夹，只保留单页 PDF
      const finalPagesDir = path.join(siteDir, 'final_pages');
      await processToFinalPages({
        htmlPagesDir: htmlPagesDir,
        finalPagesDir: finalPagesDir
      });

      // 统计最终生成的单页 PDF 数量
      const finalPdfFiles = fs.existsSync(finalPagesDir) 
        ? fs.readdirSync(finalPagesDir).filter(f => f.endsWith('.pdf')).length
        : 0;
      
      console.log(`✅ 完成: ${url} (原始 PDF: ${pdfPageCount} 页, 第一阶段 HTML: ${htmlPages.length} 个文件, 最终单页 PDF: ${finalPdfFiles} 个)`);
    } catch (err) {
      // 捕获所有错误，确保单个 URL 的失败不会阻塞其他线程
      console.error(`❌ [${new Date().toLocaleTimeString()}] ${url} 处理失败: ${err.message}`);
      if (err.stack) {
        console.error(`   错误堆栈: ${err.stack.split('\n').slice(0, 3).join('\n')}`);
      }
      // 抛出错误，让调用者决定是否继续
      throw err;
    }
}

/**
 * Worker 函数：处理多个 URL（用于并发执行）
 */
async function worker(pdfGenerator, htmlDownloader, urls, getNextUrl) {
  while (true) {
    const url = getNextUrl();
    if (!url) break;
    
    try {
      await processSingleUrl(pdfGenerator, htmlDownloader, url);
    } catch (err) {
      // 捕获错误，继续处理下一个 URL
      console.error(`❌ [${new Date().toLocaleTimeString()}] ${url} 处理失败: ${err.message}`);
      console.log(`  ⏭️  跳过该 URL，继续处理下一个...`);
    }
  }
}

/**
 * 使用 BrowserContext 处理单个 URL（用于真正的并发执行）
 */
async function processSingleUrlWithContext(pdfGenerator, htmlDownloader, url, browserContext) {
  const safeName = url.replace(/(^\w+:|^)\/\//, '').replace(/[^\w.-]/g, '_');
  const siteDir = path.join(OUTPUT_DIR, safeName);
  fs.mkdirSync(siteDir, { recursive: true });

  const pdfPath = path.join(siteDir, 'page.pdf');
  const htmlPagesDir = path.join(siteDir, 'html_pages');
  fs.mkdirSync(htmlPagesDir, { recursive: true });
  const fullHtmlPath = path.join(siteDir, 'page_full.html');

  console.log(`📥 [${new Date().toLocaleTimeString()}] 开始处理: ${url}`);

  try {
    // 第一步：使用 HtmlDownloader 下载完整的 HTML（包含所有图片和资源）
    // 优先使用 single-file CLI，失败时回退到 puppeteer（使用 browserContext）
    console.log(`  📥 正在下载完整网页（包含图片）...`);
    try {
      await htmlDownloader.download(url, fullHtmlPath, pdfGenerator.browser, {
        browserContext: browserContext // 传递 browserContext，用于并发时的 puppeteer 回退方案
      });
    } catch (downloadError) {
      console.error(`  ❌ 下载 HTML 失败: ${downloadError.message}`);
      // 检查是否生成了 HTML 文件（即使下载失败，puppeteer 回退可能已生成）
      if (!fs.existsSync(fullHtmlPath)) {
        throw new Error(`无法下载 HTML 文件: ${downloadError.message}`);
      }
      console.log(`  ⚠️  虽然下载过程报错，但检测到 HTML 文件已存在，继续处理...`);
    }

    // 第二步：生成初始 PDF（使用 context 创建 page）
    console.log(`  📄 正在生成 PDF...`);
    const pdfPage = await browserContext.newPage();
    await pdfPage.setDefaultTimeout(300000);
    await pdfPage.setExtraHTTPHeaders({ Referer: url });
    await pdfPage.setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36');
    
    try {
      await pdfPage.goto(url, { waitUntil: 'networkidle2', timeout: 300000 });
      
      // 滚动页面
      await pdfPage.evaluate(async () => {
        await new Promise(resolve => {
          let totalHeight = 0;
          const distance = 300;
          const timer = setInterval(() => {
            window.scrollBy(0, distance);
            totalHeight += distance;
            if (totalHeight >= document.body.scrollHeight) {
              clearInterval(timer);
              resolve();
            }
          }, 100);
        });
      });
      
      // 等待图片加载
      await pdfPage.evaluate(async () => {
        const imgs = Array.from(document.images);
        for (const img of imgs) {
          if (!img.complete) {
            await new Promise(resolve => {
              img.addEventListener('load', resolve);
              img.addEventListener('error', resolve);
              setTimeout(resolve, 10000);
            });
          }
        }
      });
      
      await pdfPage.pdf({
        ...pdfGenerator.pdfOptions,
        path: pdfPath,
        timeout: 300000
      });
      await pdfPage.close();
      console.log(`  ✅ PDF 已生成: ${pdfPath}`);
    } catch (pdfError) {
      await pdfPage.close();
      console.error(`  ❌ 生成 PDF 失败: ${pdfError.message}`);
      if (!fs.existsSync(pdfPath)) {
        throw new Error(`无法生成 PDF 文件: ${pdfError.message}`);
      }
      console.log(`  ⚠️  虽然 PDF 生成过程报错，但检测到 PDF 文件已存在，继续处理...`);
    }

    // 后续步骤与 processSingleUrl 相同，但使用 context 创建 page
    const fullHtml = fs.readFileSync(fullHtmlPath, 'utf-8');
    if (!fullHtml || fullHtml.length === 0) {
      throw new Error('HTML 文件为空，无法继续处理');
    }
    console.log(`  ✅ 已读取 HTML 文件 (${(fullHtml.length / 1024).toFixed(2)} KB)`);

    const pdfPageCount = await getPdfPageCount(pdfPath);
    console.log(`  📄 PDF 共有 ${pdfPageCount} 页`);

    if (pdfPageCount === 0) {
      console.error(`  ❌ 无法读取 PDF 页数，跳过 HTML 生成`);
      return;
    }

    // 加载HTML到浏览器以获取元素位置信息（使用 context 创建 page）
    console.log(`  🌐 正在加载HTML到浏览器以获取元素位置...`);
    const tempPage = await browserContext.newPage();
    // 并发时使用更长的超时时间
    const pageTimeout = 600000; // 10 分钟（并发时）
    const contentTimeout = 360000; // 6 分钟（并发时）
    await tempPage.setDefaultTimeout(pageTimeout);
    await tempPage.setContent(fullHtml, { waitUntil: 'domcontentloaded', timeout: contentTimeout });
    
    // 等待图片加载
    await tempPage.evaluate(async () => {
      const imgs = Array.from(document.images);
      await Promise.all(imgs.map(img => {
        if (img.complete) return Promise.resolve();
        return new Promise(resolve => {
          const timeout = setTimeout(resolve, 3000);
          img.addEventListener('load', () => { clearTimeout(timeout); resolve(); });
          img.addEventListener('error', () => { clearTimeout(timeout); resolve(); });
        });
      }));
    });

    // 步骤1: 获取元素位置信息
    const elementsInfo = await getElementPositions(tempPage);

    // 步骤2: 按PDF页数拆分元素
    const pageData = splitElementsByPageHeight(elementsInfo, pdfPageCount);

    // 步骤2.5: 获取样式并生成共享 CSS 文件
    const allStyles = await tempPage.evaluate(() => {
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
    
    const cssFilePath = generateSharedCssFile(allStyles, htmlPagesDir);
    
    if (!fs.existsSync(cssFilePath)) {
      console.error(`  ❌ CSS 文件不存在: ${cssFilePath}`);
    } else {
      console.log(`  ✅ CSS 文件已生成: ${cssFilePath}`);
    }

    // 步骤3: 生成精准的HTML页面
    console.log(`  📝 第一阶段：根据元素位置生成精准的 HTML 文件...`);
    const htmlPages = await generatePreciseHtmlPages(pageData, fullHtml, tempPage, cssFilePath);
    await tempPage.close();

    // 第一阶段：保存每一页的 HTML 并生成对应的 PDF
    console.log(`  📋 第一阶段：保存 ${htmlPages.length} 个 HTML 文件到 html_pages 文件夹...`);
    
    for (const pageInfo of htmlPages) {
      const pageNumStr = String(pageInfo.pageNum).padStart(3, '0');
      const htmlPagePath = path.join(htmlPagesDir, `page_${pageNumStr}.html`);
      const pdfPagePath = path.join(htmlPagesDir, `page_${pageNumStr}.pdf`);
      
      // 保存 HTML
      fs.writeFileSync(htmlPagePath, pageInfo.html, 'utf-8');
      console.log(`  ✅ 已保存: ${htmlPagePath} (${pageInfo.elementCount} 个元素)`);
      
      // 为每个 HTML 生成对应的 PDF（使用 context 创建 page）
      await generatePdfForHtml({
        htmlPath: htmlPagePath,
        pdfPath: pdfPagePath,
        htmlContent: pageInfo.html,
        browser: pdfGenerator.browser,
        browserContext: browserContext, // 传递 context
        pdfGenerator: pdfGenerator,
        cssFilePath: cssFilePath
      });
    }

    // 第二阶段：处理 html_pages 文件夹，只保留单页 PDF
    const finalPagesDir = path.join(siteDir, 'final_pages');
    await processToFinalPages({
      htmlPagesDir: htmlPagesDir,
      finalPagesDir: finalPagesDir
    });

    // 统计最终生成的单页 PDF 数量
    const finalPdfFiles = fs.existsSync(finalPagesDir) 
      ? fs.readdirSync(finalPagesDir).filter(f => f.endsWith('.pdf')).length
      : 0;
    
    console.log(`✅ 完成: ${url} (原始 PDF: ${pdfPageCount} 页, 第一阶段 HTML: ${htmlPages.length} 个文件, 最终单页 PDF: ${finalPdfFiles} 个)`);
  } catch (err) {
    console.error(`❌ [${new Date().toLocaleTimeString()}] ${url} 处理失败: ${err.message}`);
    if (err.stack) {
      console.error(`   错误堆栈: ${err.stack.split('\n').slice(0, 3).join('\n')}`);
    }
    throw err;
  }
}

// 主函数
(async () => {
  // 创建计时器并开始计时
  const timer = new TaskTimer();
  const startTimeStr = timer.start();
  
  if (CONCURRENCY === 1) {
    console.log(`📘 读取到 ${urls.length} 个网址，将顺序执行（一个接一个处理）`);
  } else {
    console.log(`📘 读取到 ${urls.length} 个网址，将以 ${CONCURRENCY} 并发执行`);
  }
  console.log(`⏰ 任务开始时间: ${startTimeStr}`);
  
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // 创建 BatchPdfGenerator 实例
  const pdfGenerator = new BatchPdfGenerator({
    outputDir: OUTPUT_DIR,
    concurrency: CONCURRENCY,
    browserOptions: {
      protocolTimeout: 300000, // 5 分钟
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage', // 避免共享内存问题
        '--disable-gpu' // 禁用 GPU，减少资源占用
      ]
    },
    pdfOptions: {
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: `${config.MARGIN_TOP_MM}mm`, bottom: `${config.MARGIN_BOTTOM_MM}mm` }
    }
  });

  // 启动浏览器
  await pdfGenerator.launchBrowser();

  // 创建 HtmlDownloader 实例
  const htmlDownloader = new HtmlDownloader({
    browser: pdfGenerator.browser,
    logger: console
  });

  // 如果并发数为 1，顺序执行；否则并发执行
  if (CONCURRENCY === 1) {
    // 顺序执行：一个接一个处理 URL
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      console.log(`\n📌 [${i + 1}/${urls.length}] 开始处理: ${url}`);
      try {
        // 直接调用 processSingleUrl 处理单个 URL
        await processSingleUrl(pdfGenerator, htmlDownloader, url);
      } catch (err) {
        console.error(`❌ URL ${i + 1} 处理失败: ${err.message}`);
        // 继续处理下一个 URL
      }
    }
    await pdfGenerator.closeBrowser();
  } else {
    // 并发执行：为每个 worker 创建独立的 BrowserContext 以实现真正并发
    // 使用 BrowserContext 可以真正实现并发，避免资源竞争
    console.log(`  🔧 为每个 worker 创建独立的 BrowserContext 以实现真正并发...`);
    
    // 创建 BrowserContext 池
    const contexts = [];
    for (let i = 0; i < CONCURRENCY; i++) {
      const context = await pdfGenerator.browser.createBrowserContext();
      contexts.push(context);
      console.log(`  ✅ 创建 BrowserContext ${i + 1}/${CONCURRENCY}`);
    }
    
    // 为每个 context 创建独立的 pdfGenerator 和 htmlDownloader
    const workers = contexts.map(async (context, index) => {
      // 为每个 context 创建独立的 pdfGenerator（使用同一个 browser，但不同的 context）
      const contextPdfGenerator = {
        browser: pdfGenerator.browser, // 共享 browser 实例
        browserContext: context, // 使用独立的 context
        outputDir: pdfGenerator.outputDir,
        pdfOptions: pdfGenerator.pdfOptions,
        concurrency: 1, // 每个 worker 内部是顺序的
        generatePdfFromPage: pdfGenerator.generatePdfFromPage.bind(pdfGenerator)
      };
      
      // 创建独立的 htmlDownloader（使用独立的 context）
      const contextHtmlDownloader = new HtmlDownloader({
        browser: pdfGenerator.browser,
        browserContext: context, // 使用独立的 context
        logger: console
      });
      
      // Worker 函数：从队列中获取 URL 并处理
      let urlIndex = index; // 每个 worker 从不同的起始位置开始
      while (urlIndex < urls.length) {
        const url = urls[urlIndex];
        urlIndex += CONCURRENCY; // 轮询分配 URL
        
        if (!url) continue;
        
        try {
          console.log(`  [Worker ${index + 1}] 开始处理: ${url}`);
          await processSingleUrlWithContext(contextPdfGenerator, contextHtmlDownloader, url, context);
        } catch (err) {
          console.error(`  [Worker ${index + 1}] ❌ ${url} 处理失败: ${err.message}`);
        }
      }
      
      // 关闭 context
      await context.close();
      console.log(`  ✅ BrowserContext ${index + 1} 已关闭`);
    });
    
    await Promise.all(workers);
    await pdfGenerator.closeBrowser();
  }
  
  // 结束计时并打印统计报告
  timer.end();
  timer.printReport(OUTPUT_DIR);
  
  console.log('🎉 所有任务完成！');
})();

module.exports = {
  worker
};

