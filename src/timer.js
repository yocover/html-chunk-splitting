/**
 * 计时器和统计工具类
 */

const fs = require('fs');
const path = require('path');

class TaskTimer {
  constructor() {
    this.startTime = null;
    this.endTime = null;
    this.startTimeStr = null;
    this.endTimeStr = null;
  }

  /**
   * 开始计时
   */
  start() {
    this.startTime = Date.now();
    this.startTimeStr = new Date().toLocaleString('zh-CN');
    return this.startTimeStr;
  }

  /**
   * 结束计时
   */
  end() {
    this.endTime = Date.now();
    this.endTimeStr = new Date().toLocaleString('zh-CN');
    return this.endTimeStr;
  }

  /**
   * 获取总耗时（毫秒）
   */
  getTotalTimeMs() {
    if (!this.startTime || !this.endTime) {
      return 0;
    }
    return this.endTime - this.startTime;
  }

  /**
   * 格式化耗时显示
   */
  formatTime(totalTimeMs) {
    const totalTimeSeconds = Math.floor(totalTimeMs / 1000);
    const totalTimeMinutes = Math.floor(totalTimeSeconds / 60);
    const totalTimeHours = Math.floor(totalTimeMinutes / 60);
    
    if (totalTimeHours > 0) {
      return `${totalTimeHours} 小时 ${totalTimeMinutes % 60} 分钟 ${totalTimeSeconds % 60} 秒`;
    } else if (totalTimeMinutes > 0) {
      return `${totalTimeMinutes} 分钟 ${totalTimeSeconds % 60} 秒`;
    } else {
      return `${totalTimeSeconds} 秒`;
    }
  }

  /**
   * 统计 final_pages 目录下的文件
   * @param {string} outputDir - 输出目录
   * @returns {Object} 统计结果 {htmlFiles, pdfFiles, totalFiles}
   */
  static countFinalFiles(outputDir) {
    let totalFinalHtmlFiles = 0;
    let totalFinalPdfFiles = 0;
    
    if (!fs.existsSync(outputDir)) {
      return {
        htmlFiles: 0,
        pdfFiles: 0,
        totalFiles: 0
      };
    }
    
    // 遍历所有输出目录，统计 final_pages 中的文件
    const siteDirs = fs.readdirSync(outputDir, { withFileTypes: true })
      .filter(dirent => dirent.isDirectory())
      .map(dirent => dirent.name);
    
    for (const siteDir of siteDirs) {
      const finalPagesDir = path.join(outputDir, siteDir, 'final_pages');
      if (fs.existsSync(finalPagesDir)) {
        const files = fs.readdirSync(finalPagesDir);
        const htmlFiles = files.filter(f => f.endsWith('.html') && f.startsWith('page_'));
        const pdfFiles = files.filter(f => f.endsWith('.pdf') && f.startsWith('page_'));
        totalFinalHtmlFiles += htmlFiles.length;
        totalFinalPdfFiles += pdfFiles.length;
      }
    }
    
    return {
      htmlFiles: totalFinalHtmlFiles,
      pdfFiles: totalFinalPdfFiles,
      totalFiles: totalFinalHtmlFiles + totalFinalPdfFiles
    };
  }

  /**
   * 计算性能指标
   * @param {number} totalTimeMs - 总耗时（毫秒）
   * @param {number} totalFiles - 文件总数
   * @returns {Object} 性能指标
   */
  static calculatePerformance(totalTimeMs, totalFiles) {
    if (totalFiles === 0) {
      return {
        avgTimePerFile: 0,
        avgTimePerFileSeconds: '0.00',
        avgTimePerFileMinutes: '0.00',
        filesPerMinute: '0.00',
        filesPerHour: '0.00'
      };
    }
    
    const totalTimeSeconds = totalTimeMs / 1000;
    const avgTimePerFile = totalTimeMs / totalFiles;
    const avgTimePerFileSeconds = (avgTimePerFile / 1000).toFixed(2);
    const avgTimePerFileMinutes = (avgTimePerFile / 60000).toFixed(2);
    const filesPerMinute = (totalFiles / (totalTimeSeconds / 60)).toFixed(2);
    const filesPerHour = (totalFiles / (totalTimeSeconds / 3600)).toFixed(2);
    
    return {
      avgTimePerFile,
      avgTimePerFileSeconds,
      avgTimePerFileMinutes,
      filesPerMinute,
      filesPerHour
    };
  }

  /**
   * 打印统计报告
   * @param {string} outputDir - 输出目录
   */
  printReport(outputDir) {
    if (!this.startTime || !this.endTime) {
      console.log('⚠️  计时器未正确启动或结束');
      return;
    }
    
    const totalTimeMs = this.getTotalTimeMs();
    const timeDisplay = this.formatTime(totalTimeMs);
    
    // 统计文件
    const fileStats = TaskTimer.countFinalFiles(outputDir);
    
    // 计算性能指标
    const performance = TaskTimer.calculatePerformance(totalTimeMs, fileStats.totalFiles);
    
    // 输出统计信息
    console.log('\n' + '='.repeat(60));
    console.log('📊 任务完成统计');
    console.log('='.repeat(60));
    console.log(`⏰ 开始时间: ${this.startTimeStr}`);
    console.log(`⏰ 结束时间: ${this.endTimeStr}`);
    console.log(`⏱️  总耗时: ${timeDisplay} (${totalTimeMs} 毫秒)`);
    console.log(`📄 最终生成的 HTML 文件数: ${fileStats.htmlFiles} 个`);
    console.log(`📄 最终生成的 PDF 文件数: ${fileStats.pdfFiles} 个`);
    console.log(`📦 最终生成的文件总数: ${fileStats.totalFiles} 个`);
    
    if (fileStats.totalFiles > 0) {
      console.log(`⚡ 平均每个文件耗时: ${performance.avgTimePerFileSeconds} 秒 (${performance.avgTimePerFileMinutes} 分钟)`);
      console.log(`📈 处理速度: ${performance.filesPerMinute} 个文件/分钟 (${performance.filesPerHour} 个文件/小时)`);
    }
    
    console.log('='.repeat(60));
  }
}

module.exports = TaskTimer;

