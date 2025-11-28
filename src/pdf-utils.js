/**
 * PDF 工具函数
 */

const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');

// pdfjs-dist 的导入（新版本使用 ES 模块）
// 将在函数中动态导入
let pdfjsLib;

/**
 * 获取 PDF 页数
 */
async function getPdfPageCount(pdfPath) {
  try {
    const pdfBytes = fs.readFileSync(pdfPath);
    const pdfDoc = await PDFDocument.load(pdfBytes);
    return pdfDoc.getPageCount();
  } catch (err) {
    console.error(`读取 PDF 页数失败: ${err.message}`);
    return 0;
  }
}

/**
 * 删除 PDF 的指定页面
 * @param {string} pdfPath - PDF 文件路径
 * @param {number} pageNum - 要删除的页码（从 1 开始）
 * @param {string} outputPath - 输出文件路径（可选，如果不提供则覆盖原文件）
 * @returns {Promise<string>} 返回输出文件路径
 */
async function removePdfPage(pdfPath, pageNum, outputPath = null) {
  try {
    const pdfBytes = fs.readFileSync(pdfPath);
    const pdfDoc = await PDFDocument.load(pdfBytes);
    
    const totalPages = pdfDoc.getPageCount();
    if (pageNum < 1 || pageNum > totalPages) {
      throw new Error(`页码 ${pageNum} 超出范围（1-${totalPages}）`);
    }
    
    // 删除指定页面（pdf-lib 使用 0-based 索引）
    pdfDoc.removePage(pageNum - 1);
    
    // 保存修改后的 PDF
    const output = outputPath || pdfPath;
    const modifiedPdfBytes = await pdfDoc.save();
    fs.writeFileSync(output, modifiedPdfBytes);
    
    return output;
  } catch (err) {
    throw new Error(`删除 PDF 页面失败: ${err.message}`);
  }
}

/**
 * 检测 PDF 的指定页面是否是空白页（没有文字和图片）
 * @param {string} pdfPath - PDF 文件路径
 * @param {number} pageNum - 要检测的页码（从 1 开始）
 * @returns {Promise<boolean>} 如果是空白页返回 true，否则返回 false
 */
async function isPdfPageBlank(pdfPath, pageNum) {
  try {
    // 使用 pdf.js 提取指定页面的文本内容
    if (!pdfjsLib) {
      try {
        const pdfjsModule = await import('pdfjs-dist/legacy/build/pdf.mjs');
        pdfjsLib = pdfjsModule.default || pdfjsModule;
      } catch (e) {
        try {
          const pdfjsModule = await import('pdfjs-dist/build/pdf.mjs');
          pdfjsLib = pdfjsModule.default || pdfjsModule;
        } catch (e2) {
          console.warn(`无法加载 pdfjs-dist，无法检测空白页: ${e2.message}`);
          return false; // 如果无法加载，默认认为不是空白页
        }
      }
      
      if (pdfjsLib.GlobalWorkerOptions) {
        // 尝试多个可能的路径
        const possiblePaths = [
          path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs'),
          path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs'),
          path.join(__dirname, '..', '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs')
        ];
        for (const workerPath of possiblePaths) {
          if (fs.existsSync(workerPath)) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = workerPath;
            break;
          }
        }
      }
    }
    
    const data = new Uint8Array(fs.readFileSync(pdfPath));
    const loadingTask = pdfjsLib.getDocument({ data });
    const pdf = await loadingTask.promise;
    
    if (pageNum < 1 || pageNum > pdf.numPages) {
      return false;
    }
    
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    
    // 检查是否有文本内容
    const hasText = textContent.items && textContent.items.length > 0;
    if (hasText) {
      // 检查文本是否为空（去除空白字符后）
      const text = textContent.items.map(item => item.str).join(' ').trim();
      if (text.length > 0) {
        return false; // 有文本内容，不是空白页
      }
    }
    
    // 检查是否有图片（通过检查操作符）
    try {
      const operatorList = await page.getOperatorList();
      // 检查是否有图片操作符（Do, BI, ID, EI 等）
      const hasImage = operatorList.fnArray.some((op, index) => {
        const opName = operatorList.fnArray[index];
        // 常见的图片相关操作符
        return opName === 69 || opName === 70 || opName === 71 || opName === 72; // Do, BI, ID, EI
      });
      if (hasImage) {
        return false; // 有图片，不是空白页
      }
    } catch (opErr) {
      // 如果无法获取操作符列表，只检查文本
      console.warn(`无法检查图片内容: ${opErr.message}`);
    }
    
    // 没有文本和图片，认为是空白页
    return true;
  } catch (err) {
    console.warn(`检测空白页失败: ${err.message}`);
    return false; // 检测失败时，默认认为不是空白页，避免误删
  }
}

/**
 * 使用 pdf.js 解析 PDF，提取每一页的文本内容和位置信息
 */
async function extractTextFromPdf(pdfPath) {
  // 动态导入 pdfjs-dist（使用 legacy 构建版本，适用于 Node.js）
  if (!pdfjsLib) {
    try {
      // 尝试使用 legacy 构建
      const pdfjsModule = await import('pdfjs-dist/legacy/build/pdf.mjs');
      pdfjsLib = pdfjsModule.default || pdfjsModule;
    } catch (e) {
      // 如果 legacy 不存在，尝试直接导入（可能需要 polyfill）
      try {
        const pdfjsModule = await import('pdfjs-dist/build/pdf.mjs');
        pdfjsLib = pdfjsModule.default || pdfjsModule;
      } catch (e2) {
        throw new Error('无法加载 pdfjs-dist，请确保已正确安装');
      }
    }
    
    // 设置 worker（如果需要）
    if (pdfjsLib.GlobalWorkerOptions) {
      // 尝试多个可能的路径
      const possiblePaths = [
        path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs'),
        path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs'),
        path.join(__dirname, '..', '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs')
      ];
      for (const workerPath of possiblePaths) {
        if (fs.existsSync(workerPath)) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = workerPath;
          break;
        }
      }
    }
  }
  
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdf = await loadingTask.promise;
  
  const pages = [];
  
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    
    // 提取文本内容
    const textContent = await page.getTextContent();
    
    const textItems = [];
    for (const item of textContent.items) {
      // 获取文本的位置信息
      const transform = item.transform;
      const x = transform[4];
      const y = viewport.height - transform[5]; // PDF 坐标系是倒置的
      
      textItems.push({
        text: item.str,
        x: x,
        y: y,
        width: item.width || 0,
        height: item.height || 0,
        fontSize: item.transform ? Math.abs(item.transform[0]) : 0,
        fontName: item.fontName || ''
      });
    }
    
    pages.push({
      pageNum: pageNum,
      viewport: {
        width: viewport.width,
        height: viewport.height
      },
      textItems: textItems,
      fullText: textItems.map(item => item.text).join(' ')
    });
  }
  
  return pages;
}

module.exports = {
  getPdfPageCount,
  removePdfPage,
  isPdfPageBlank,
  extractTextFromPdf
};

