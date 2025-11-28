/**
 * HTML 拆分算法模块
 */

const config = require('./config');

/**
 * 根据PDF页数和元素位置信息拆分HTML
 * 这是精准拆分算法的核心逻辑
 * 优化：对于单页 PDF，使用实际 A4 内容高度而不是整个文档高度
 */
function splitElementsByPageHeight(elementsInfo, pdfPageCount) {
  console.log(`  📄 开始按 ${pdfPageCount} 页进行元素拆分...`);

  const { elements, documentHeight } = elementsInfo;
  const pages = [];

  // 优化：对于单页 PDF，使用实际 A4 内容高度；对于多页，使用文档高度平均分配
  // 这样可以避免单页 PDF 时包含整个网页的所有内容
  let effectivePageHeight;
  if (pdfPageCount === 1) {
    // 单页 PDF：使用实际 A4 内容高度（像素）
    effectivePageHeight = config.CONTENT_HEIGHT_PX;
    console.log(`  📐 单页 PDF，使用实际 A4 内容高度: ${effectivePageHeight.toFixed(2)}px (${config.CONTENT_HEIGHT_MM}mm)`);
  } else {
    // 多页 PDF：使用文档高度平均分配
    effectivePageHeight = documentHeight / pdfPageCount;
    console.log(`  📐 多页 PDF，每页预估高度: ${effectivePageHeight.toFixed(2)}px`);
  }

  // 用于跟踪已分配的元素，避免重复
  const assignedElements = new Set();
  
  for (let pageNum = 1; pageNum <= pdfPageCount; pageNum++) {
    const pageStartY = (pageNum - 1) * effectivePageHeight;
    const pageEndY = pageNum * effectivePageHeight;

    console.log(`  📋 处理第 ${pageNum} 页: ${pageStartY.toFixed(2)}px - ${pageEndY.toFixed(2)}px`);

    // 找到属于当前页面的元素
    const pageElements = [];
    const pageElementIds = new Set();

    for (const element of elements) {
      // 跳过已经分配给其他页面的元素
      if (assignedElements.has(element.uniqueId)) {
        continue;
      }

      // 判断元素是否属于当前页面
      const elementCenter = element.top + (element.height / 2);
      const elementOverlapStart = Math.max(element.top, pageStartY);
      const elementOverlapEnd = Math.min(element.bottom, pageEndY);
      const overlapHeight = Math.max(0, elementOverlapEnd - elementOverlapStart);
      const overlapRatio = element.height > 0 ? overlapHeight / element.height : 0;

      // 优化：对于单页 PDF，更严格地限制元素范围
      // 如果元素中心在当前页面范围内，或者重叠面积超过50%，则归属到当前页面
      let belongsToPage = false;
      if (pdfPageCount === 1) {
        // 单页 PDF：只包含完全在页面范围内的元素，或者顶部在页面内且大部分内容在页面内
        belongsToPage = (element.top >= pageStartY && element.top < pageEndY) || 
                        (elementCenter >= pageStartY && elementCenter < pageEndY) ||
                        (overlapRatio > 0.6); // 提高重叠阈值到 60%
      } else {
        // 多页 PDF：使用原有逻辑
        belongsToPage = (elementCenter >= pageStartY && elementCenter < pageEndY) || overlapRatio > 0.5;
      }

      if (belongsToPage) {
        // 检查是否是其他已添加元素的子元素（避免重复）
        let isChild = false;
        for (const existing of pageElements) {
          // 如果当前元素的区域完全包含在已添加元素中，跳过
          if (element.top >= existing.top && 
              element.bottom <= existing.bottom &&
              element.left >= existing.left &&
              element.right <= existing.right &&
              element.width * element.height < existing.width * existing.height * 0.8) {
            isChild = true;
            break;
          }
        }
        
        if (!isChild) {
          // 优化：限制元素的最大高度，防止超出页面
          const maxElementHeight = effectivePageHeight - Math.max(0, element.top - pageStartY);
          const constrainedHeight = Math.min(element.height, maxElementHeight);
          
          pageElements.push({
            ...element,
            // 调整元素位置：相对于当前页面顶部
            adjustedTop: Math.max(0, element.top - pageStartY),
            adjustedBottom: Math.min(effectivePageHeight, element.bottom - pageStartY),
            // 如果元素超出页面，限制其高度
            adjustedHeight: constrainedHeight,
            originalTop: element.top,
            pageNum: pageNum
          });
          pageElementIds.add(element.uniqueId);
          // 标记为已分配
          assignedElements.add(element.uniqueId);
        }
      }
    }

    console.log(`    → 第 ${pageNum} 页包含 ${pageElements.length} 个元素`);

    const dedupedElements = removeAncestorDuplicates(pageElements);

    if (dedupedElements.length !== pageElements.length) {
      console.log(`    🔁 去重后元素数量: ${pageElements.length} → ${dedupedElements.length}`);
    }

    pages.push({
      pageNum: pageNum,
      elements: dedupedElements,
      pageStartY: pageStartY,
      pageEndY: pageEndY,
      pageHeight: effectivePageHeight
    });
  }

  return pages;
}

function removeAncestorDuplicates(elements) {
  if (!Array.isArray(elements) || elements.length === 0) {
    return elements || [];
  }

  const normalizePath = (path) => (path || '').replace(/\s+/g, ' ').trim();

  const sorted = [...elements].sort((a, b) => {
    const depthDiff = (b.domDepth || 0) - (a.domDepth || 0);
    if (depthDiff !== 0) return depthDiff;
    return (a.top || 0) - (b.top || 0);
  });

  const kept = [];

  sorted.forEach(element => {
    const currentPath = normalizePath(element.domPath);
    if (!currentPath) {
      kept.push(element);
      return;
    }

    const isAncestor = kept.some(existing => {
      const existingPath = normalizePath(existing.domPath);
      if (!existingPath) return false;
      if (existingPath === currentPath) return true;
      return existingPath.startsWith(`${currentPath} >`);
    });

    if (!isAncestor) {
      kept.push(element);
    }
  });

  return kept;
}

module.exports = {
  splitElementsByPageHeight,
  removeAncestorDuplicates
};

