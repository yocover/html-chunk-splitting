/**
 * 元素位置提取模块
 */

/**
 * 获取页面中所有元素的位置信息
 * 这是精准拆分算法的核心：获取每个元素在页面中的准确位置
 */
async function getElementPositions(page) {
  console.log('  📍 正在获取页面元素位置信息...');

  const elementsInfo = await page.evaluate(() => {
    const getDomPath = (element) => {
      if (!element || element.nodeType !== 1) return '';
      const pathSegments = [];
      let current = element;
      while (current && current.nodeType === 1) {
        let selector = current.tagName.toLowerCase();
        if (current.id) {
          selector += `#${current.id}`;
          pathSegments.unshift(selector);
          break;
        } else {
          let siblingIndex = 1;
          let sibling = current.previousElementSibling;
          while (sibling) {
            if (sibling.tagName === current.tagName) {
              siblingIndex++;
            }
            sibling = sibling.previousElementSibling;
          }
          selector += `:nth-of-type(${siblingIndex})`;
        }
        pathSegments.unshift(selector);
        current = current.parentElement;
      }
      return pathSegments.join(' > ');
    };

    // 获取所有可能包含内容的元素
    const selectors = [
      'div', 'section', 'article', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'li', 'td', 'th', 'blockquote', 'figure', 'figcaption', 'header', 'footer',
      'main', 'aside', 'nav', 'span', 'img', 'video', 'canvas', 'svg', 'table', 'tr'
    ];

    const elements = [];

    for (const selector of selectors) {
      const nodeList = document.querySelectorAll(selector);
      for (const element of nodeList) {
        // 跳过不可见或空的元素
        const rect = element.getBoundingClientRect();
        const computedStyle = window.getComputedStyle(element);

        if (rect.height === 0 || rect.width === 0 ||
            computedStyle.display === 'none' ||
            computedStyle.visibility === 'hidden') {
          continue;
        }

        // 获取元素的文本内容（如果有）
        const textContent = element.textContent ? element.textContent.trim() : '';

        // 跳过没有内容的元素（除非是图片、视频等媒体元素）
        const isMediaElement = ['IMG', 'VIDEO', 'CANVAS', 'SVG'].includes(element.tagName);
        if (!isMediaElement && textContent.length === 0) {
          continue;
        }

        // 对于图片元素，确保获取完整的 src 和 srcset
        let fullHTML = element.outerHTML;
        if (isMediaElement && element.tagName === 'IMG') {
          const img = element;
          // 如果 outerHTML 被截断，手动构建完整的 img 标签
          if (img.src || img.srcset || img.dataset.src) {
            const imgSrc = img.src || img.dataset.src || '';
            const imgSrcset = img.srcset || img.dataset.srcset || '';
            const imgAlt = img.alt || '';
            const imgClass = img.className || '';
            fullHTML = `<img src="${imgSrc}" ${imgSrcset ? `srcset="${imgSrcset}"` : ''} alt="${imgAlt}" class="${imgClass}" />`;
          }
        }

        // 对于图片，保存完整的属性信息
        let imgAttributes = {};
        if (isMediaElement && element.tagName === 'IMG') {
          const img = element;
          imgAttributes = {
            src: img.src || '',
            srcset: img.srcset || '',
            dataSrc: img.dataset.src || '',
            dataSrcset: img.dataset.srcset || '',
            alt: img.alt || '',
            loading: img.loading || ''
          };
        }

        const domPath = getDomPath(element);
        const domDepth = domPath ? domPath.split(' > ').length : 0;

        elements.push({
          tagName: element.tagName,
          className: element.className,
          id: element.id,
          textContent: textContent.substring(0, 200), // 限制文本长度
          top: rect.top + window.scrollY, // 相对于文档顶部的位置
          left: rect.left + window.scrollX,
          width: rect.width,
          height: rect.height,
          bottom: rect.top + window.scrollY + rect.height,
          right: rect.left + window.scrollX + rect.width,
          outerHTML: fullHTML, // 保留完整HTML，特别是图片
          isMediaElement: isMediaElement,
          zIndex: computedStyle.zIndex,
          position: computedStyle.position,
          // 添加唯一标识符，用于去重
          domPath,
          domDepth,
          uniqueId: element.id || domPath || `${element.tagName}-${rect.top}-${rect.left}`,
          // 保存图片属性
          imgAttributes: imgAttributes
        });
      }
    }

    // 按照top位置排序
    elements.sort((a, b) => a.top - b.top);

    return {
      elements: elements,
      documentHeight: Math.max(
        document.body.scrollHeight,
        document.body.offsetHeight,
        document.documentElement.clientHeight,
        document.documentElement.scrollHeight,
        document.documentElement.offsetHeight
      ),
      documentWidth: Math.max(
        document.body.scrollWidth,
        document.body.offsetWidth,
        document.documentElement.clientWidth,
        document.documentElement.scrollWidth,
        document.documentElement.offsetWidth
      )
    };
  });

  console.log(`  ✅ 获取到 ${elementsInfo.elements.length} 个元素，文档高度: ${elementsInfo.documentHeight}px`);
  return elementsInfo;
}

module.exports = {
  getElementPositions
};

