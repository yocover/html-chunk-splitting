/**
 * 批量抓取网页 -> 保存 PDF + 内联样式的 HTML
 * 现已封装为可复用工具类：BatchPdfGenerator
 */

const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const fsp = fs.promises;

const DEFAULT_BROWSER_OPTIONS = {
  headless: true,
  args: [
    '--no-sandbox', 
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage', // 避免共享内存问题
    '--disable-gpu' // 禁用 GPU，减少资源占用
  ],
  protocolTimeout: 300000 // 增加到 5 分钟，应对多线程并发
};

const DEFAULT_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const DEFAULT_REFERER = 'https://www.bbc.com/';

class BatchPdfGenerator {
  constructor(options = {}) {
    this.outputDir = options.outputDir ? path.resolve(options.outputDir) : path.join(process.cwd(), 'output');
    this.concurrency = Math.max(1, options.concurrency || 3);
    this.browserOptions = { ...DEFAULT_BROWSER_OPTIONS, ...(options.browserOptions || {}) };
    this.pdfOptions = {
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '10mm', bottom: '10mm' },
      ...(options.pdfOptions || {})
    };
    this.referer = options.referer || DEFAULT_REFERER;
    this.userAgent = options.userAgent || DEFAULT_USER_AGENT;
    this.logger = options.logger || console;
    this.browser = null;
  }

  async generateFromFile(urlFile = 'urls.txt') {
    const resolvedPath = path.resolve(urlFile);
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`未找到 ${resolvedPath}，请创建文件并写入网址列表`);
    }

    const content = await fsp.readFile(resolvedPath, 'utf-8');
    const urls = content
      .split(/\r?\n/)
      .map(u => u.trim())
      .filter(Boolean);

    if (!urls.length) {
      this.logger.warn(`⚠️ ${resolvedPath} 中没有可用网址，已跳过`);
      return;
    }

    this.logger.log(`📘 读取到 ${urls.length} 个网址，将以 ${this.concurrency} 并发执行`);
    await this.generateFromUrls(urls);
  }

  async generateFromUrls(urls = []) {
    if (!urls.length) {
      this.logger.warn('⚠️ 未提供任何网址，任务结束');
      return;
    }

    await this.ensureDir(this.outputDir);
    await this.launchBrowser();

    const queue = [...urls];
    const workerCount = Math.min(this.concurrency, queue.length);
    const workers = Array.from({ length: workerCount }, () => this.worker(queue));
    await Promise.all(workers);

    await this.closeBrowser();
    this.logger.log('🎉 所有任务完成！');
  }

  async worker(queue) {
    while (queue.length > 0) {
      const url = queue.shift();
      if (!url) break;
      try {
        await this.handleSingleUrl(url);
      } catch (err) {
        this.logger.error(`❌ ${url} 失败: ${err.message}`);
      }
    }
  }

  async handleSingleUrl(url) {
    const safeName = url.replace(/(^\w+:|^)\/\//, '').replace(/[^\w.-]/g, '_');
    const siteDir = path.join(this.outputDir, safeName);
    await this.ensureDir(siteDir);

    const pdfPath = path.join(siteDir, 'page.pdf');
    const htmlPath = path.join(siteDir, 'page.html');

    this.logger.log(`📥 [${new Date().toLocaleTimeString()}] 开始处理: ${url}`);

    const page = await this.browser.newPage();
    // 增加超时时间，应对多线程并发时的资源竞争
    await page.setDefaultTimeout(300000); // 5 分钟
    await page.setExtraHTTPHeaders({ Referer: this.referer });
    await page.setUserAgent(this.userAgent);

    try {
      // 增加超时时间，应对多线程并发时的资源竞争
      await page.goto(url, { 
        waitUntil: 'networkidle2',
        timeout: 300000 // 5 分钟
      });
      await this.autoScroll(page);

      // 激活懒加载图片
      await page.evaluate(() => {
        document.querySelectorAll('img[data-src]').forEach(img => { img.src = img.dataset.src; });
        document.querySelectorAll('img[data-srcset]').forEach(img => { img.srcset = img.dataset.srcset; });
      });

      await page.evaluate(async () => {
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

      await page.addStyleTag({
        content: `
          table, tr, td, div, section { page-break-inside: avoid !important; break-inside: avoid !important; }
          h1, h2, h3 { page-break-after: avoid !important; }
        `
      });

      const fullHtml = await this.collectFullHtml(page);
      await fsp.writeFile(htmlPath, fullHtml, 'utf-8');
      // 增加 PDF 生成超时时间，应对多线程并发时的资源竞争
      await page.pdf({ 
        ...this.pdfOptions, 
        path: pdfPath,
        timeout: 300000 // 5 分钟
      });

      this.logger.log(`✅ 已保存: ${pdfPath} 与 ${htmlPath}`);
    } finally {
      await page.close();
    }
  }

  async collectFullHtml(page) {
    return page.evaluate(() => {
      const clone = document.cloneNode(true);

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

      const styleEl = document.createElement('style');
      styleEl.textContent = styles;
      clone.head.appendChild(styleEl);

      return '<!DOCTYPE html>\n' + clone.documentElement.outerHTML;
    });
  }

  async autoScroll(page) {
    await page.evaluate(async () => {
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
        }, 600);
      });
    });
  }

  async ensureDir(dirPath) {
    await fsp.mkdir(dirPath, { recursive: true });
  }

  async launchBrowser() {
    if (!this.browser) {
      this.browser = await puppeteer.launch(this.browserOptions);
    }
  }

  async closeBrowser() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  /**
   * 从已有的 page 对象生成 PDF
   * @param {Object} page - Puppeteer 的 page 对象
   * @param {string} pdfPath - PDF 保存路径
   * @param {Object} options - PDF 生成选项（可选，会与实例的 pdfOptions 合并）
   * @returns {Promise<void>}
   */
  async generatePdfFromPage(page, pdfPath, options = {}) {
    const pdfOptions = { ...this.pdfOptions, ...options, path: pdfPath };
    await page.pdf(pdfOptions);
  }
}

module.exports = BatchPdfGenerator;

if (require.main === module) {
  const urlFile = process.argv[2] || 'urls.txt';
  const concurrency = parseInt(process.argv[3] || '3', 10);

  const runner = new BatchPdfGenerator({ concurrency });
  runner.generateFromFile(urlFile).catch(err => {
    console.error(`❌ 执行失败: ${err.message}`);
    process.exitCode = 1;
  });
}