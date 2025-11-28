/**
 * HTML 下载工具类
 * 支持使用 single-file CLI 下载完整 HTML，失败时回退到 puppeteer 方式
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

class HtmlDownloader {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.browser = options.browser || null;
    this.singleFileCommand = options.singleFileCommand || 'single-file';
    this.browserLoadMaxTime = options.browserLoadMaxTime || 600000; // 10 分钟
    this.browserCaptureMaxTime = options.browserCaptureMaxTime || 600000; // 10 分钟
    this.browserWaitUntil = options.browserWaitUntil || 'networkIdle';
    this.browserWaitUntilDelay = options.browserWaitUntilDelay || 3000;
    this.executionTimeout = options.executionTimeout || 900000; // 15 分钟
    this.userAgent = options.userAgent || 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
  }

  /**
   * 获取 puppeteer 的浏览器路径
   */
  static getBrowserPath() {
    try {
      return puppeteer.executablePath();
    } catch (e) {
      return null;
    }
  }

  /**
   * 使用 single-file CLI 下载完整 HTML
   * @param {string} url - 要下载的 URL
   * @param {string} outputPath - 输出文件路径
   * @param {Object} options - 可选配置
   * @returns {Promise<{success: boolean, outputPath: string, size: number, method: string}>}
   */
  async downloadWithSingleFile(url, outputPath, options = {}) {
    const browserPath = options.browserPath || HtmlDownloader.getBrowserPath();
    const args = [
      url,
      outputPath,
      '--browser-load-max-time', String(options.browserLoadMaxTime || this.browserLoadMaxTime),
      '--browser-capture-max-time', String(options.browserCaptureMaxTime || this.browserCaptureMaxTime),
      '--browser-wait-until', options.browserWaitUntil || this.browserWaitUntil,
      '--browser-wait-until-delay', String(options.browserWaitUntilDelay || this.browserWaitUntilDelay)
    ];

    if (browserPath) {
      args.push('--browser-executable-path', browserPath);
    }

    this.logger.log(`  🔧 执行命令: ${this.singleFileCommand} ${args.slice(0, 2).join(' ')} ...`);

    return new Promise((resolve, reject) => {
      const child = spawn(this.singleFileCommand, args, {
        stdio: 'inherit',
        cwd: process.cwd()
      });

      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error(`single-file CLI 执行超时（${Math.round(this.executionTimeout / 60000)}分钟）`));
      }, this.executionTimeout);

      child.on('error', (error) => {
        clearTimeout(timeout);
        if (error.code === 'ENOENT') {
          reject(new Error(`找不到 ${this.singleFileCommand} 命令，请先安装: npm install -g single-file-cli`));
        } else {
          reject(error);
        }
      });

      child.on('exit', (code) => {
        clearTimeout(timeout);
        if (code === 0) {
          if (fs.existsSync(outputPath)) {
            const size = fs.statSync(outputPath).size;
            this.logger.log(`  ✅ 已使用 single-file CLI 保存完整 HTML: ${outputPath} (${(size / 1024).toFixed(2)} KB)`);
            resolve({
              success: true,
              outputPath,
              size,
              method: 'single-file'
            });
          } else {
            reject(new Error('single-file CLI 未能生成 HTML 文件'));
          }
        } else {
          reject(new Error(`single-file CLI 执行失败，退出码: ${code}`));
        }
      });
    });
  }

  /**
   * 使用 puppeteer 下载 HTML（回退方案）
   * @param {string} url - 要下载的 URL
   * @param {string} outputPath - 输出文件路径
   * @param {Object} browser - Puppeteer 浏览器实例
   * @param {Object} options - 可选配置
   * @param {Object} options.browserContext - Puppeteer BrowserContext 实例（可选，用于并发）
   * @returns {Promise<{success: boolean, outputPath: string, size: number, method: string}>}
   */
  async downloadWithPuppeteer(url, outputPath, browser, options = {}) {
    if (!browser && !this.browser) {
      throw new Error('需要提供 browser 实例才能使用 puppeteer 方式下载');
    }

    const browserInstance = browser || this.browser;
    // 如果提供了 browserContext，使用它创建 page（用于并发）；否则使用 browser
    const page = options.browserContext 
      ? await options.browserContext.newPage() 
      : await browserInstance.newPage();
    await page.setDefaultTimeout(180000);
    await page.setExtraHTTPHeaders({ Referer: url });
    await page.setUserAgent(options.userAgent || this.userAgent);

    try {
      await page.goto(url, { waitUntil: 'networkidle2', timeout: 120000 });
      await this.autoScroll(page);

      // 激活懒加载图片
      await page.evaluate(() => {
        document.querySelectorAll('img[data-src]').forEach(img => img.src = img.dataset.src);
        document.querySelectorAll('img[data-srcset]').forEach(img => img.srcset = img.dataset.srcset);
      });

      // 等待所有图片加载完成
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

      const fullHtmlContent = await page.content();
      fs.writeFileSync(outputPath, fullHtmlContent, 'utf-8');
      const size = fs.statSync(outputPath).size;
      this.logger.log(`  ✅ 已使用 puppeteer 保存 HTML: ${outputPath} (${(size / 1024).toFixed(2)} KB)`);

      return {
        success: true,
        outputPath,
        size,
        method: 'puppeteer'
      };
    } finally {
      await page.close();
    }
  }

  /**
   * 自动滚动页面
   * @param {Object} page - Puppeteer page 对象
   */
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

  /**
   * 下载完整 HTML（优先使用 single-file CLI，失败时回退到 puppeteer）
   * @param {string} url - 要下载的 URL
   * @param {string} outputPath - 输出文件路径
   * @param {Object} browser - Puppeteer 浏览器实例（用于回退方案）
   * @param {Object} options - 可选配置
   * @param {Object} options.browserContext - Puppeteer BrowserContext 实例（可选，用于并发）
   * @returns {Promise<{success: boolean, outputPath: string, size: number, method: string}>}
   */
  async download(url, outputPath, browser = null, options = {}) {
    // 优先尝试使用 single-file CLI
    try {
      return await this.downloadWithSingleFile(url, outputPath, options);
    } catch (singleFileError) {
      this.logger.warn(`  ⚠️  single-file CLI 执行失败: ${singleFileError.message}`);
      this.logger.log(`  💡 回退到使用 puppeteer 方式保存 HTML...`);

      // 回退到 puppeteer 方式，传递 browserContext（如果提供）
      return await this.downloadWithPuppeteer(url, outputPath, browser, options);
    }
  }
}

module.exports = HtmlDownloader;

