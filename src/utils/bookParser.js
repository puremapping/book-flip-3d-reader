import * as THREE from 'three';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const PAGE_CANVAS_W = 1024;
const PAGE_CANVAS_H = 1440;

const SAMPLE_BOOK_1 = `第一章 纸页间的物理光影

在数字阅读的时代，人们往往习惯了平面屏幕上的无限滚动，却渐渐遗忘了手指抚过纸张边缘时的微妙阻力与弧度。当我们把目光投向三维空间，一本书不再只是像素的堆叠，而是一个拥有厚度、重量、纸纹与光影层次的实体。

你可以用鼠标或手指轻轻按住书页边缘向右或向左拖动，观察纸张在三维空间中随受力而产生的自然弯曲。当你快速甩手松开时，页面会根据瞬时滑动速度决定干脆地翻过，或是轻柔地弹回原位。

第二章 搓书口的节奏感

在实体书阅读中，最令人着迷的动作之一便是“搓书口”。四指托住书背，拇指快速滑过书口边缘，纸张便会发出清脆密集的“哗啦啦”声，三五页纸在空中交错扇形翻飞，帮助你凭直觉快速浏览。

在本阅读器中，桌面端滚动鼠标滚轮、移动端在右侧专属“拇指搓书口热区”上下滑动，都能触发这种真实的物理反馈。低速滑动时逐页细读，高速连续滑动时则自动进入搓页模式。

第三章 合书与书口定位

当你想要暂时合上书本或跳转到全书的某一厚度的位置时，可以点击顶部的“合上书”按钮、按下键盘空格键，或在移动端使用双指捏合手势。

书本合拢后，镜头会平滑切换至便于观察书口厚度（Fore-edge）的侧俯视角，并将书口直接朝向你的视线方向。此时将鼠标悬停或用手指按住书口厚度层上下滑动，书口侧面会亮起一条金色缝隙，并实时浮现避让手指遮挡的页码与章节预估。点击或松开手指的瞬间，书本便会从你选中的缝隙处向两侧“掰开”，直接翻到对应页码。`;

const SAMPLE_BOOK_2 = `第一章 草地与微风

午后的阳光穿过树梢，落在摊开的书页上。你可以切换到“草地”阅读场景，拉大风速滑块，观察纸张外缘在微风中轻柔颤动的物理细节。

第二章 自由镜头与光影

在书桌、草地或壁炉夜读场景下，拖动书本外的空白区域或右键拖拽，即可自由旋转与缩放镜头，从任意角度欣赏纸张的曲面弧度与移动光源投下的立体阴影。`;

const SAMPLE_BOOK_3 = `第一章 书架与典藏

点击顶部“书架”按钮，所有内置典藏与你导入的本地 TXT/PDF 书籍都会整齐陈列在木质书架上。点击任意一本书的书脊即可将它取下，更换你喜欢的亚麻、皮革、牛皮纸或绒布装帧后，放在不同的环境里慢慢品读。`;

function paintPaperBase(ctx, bookTitle, pageNumber, totalPages) {
  ctx.fillStyle = '#faf5ea';
  ctx.fillRect(0, 0, PAGE_CANVAS_W, PAGE_CANVAS_H);

  const grad = ctx.createRadialGradient(
    PAGE_CANVAS_W * 0.5,
    PAGE_CANVAS_H * 0.5,
    PAGE_CANVAS_W * 0.25,
    PAGE_CANVAS_W * 0.5,
    PAGE_CANVAS_H * 0.5,
    PAGE_CANVAS_W * 0.85
  );
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(175,155,124,0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, PAGE_CANVAS_W, PAGE_CANVAS_H);

  ctx.fillStyle = 'rgba(120, 100, 75, 0.025)';
  for (let i = 0; i < 650; i += 1) {
    const rx = (i * 197) % PAGE_CANVAS_W;
    const ry = (i * 353) % PAGE_CANVAS_H;
    ctx.fillRect(rx, ry, 2, 1);
  }

  ctx.fillStyle = '#8b7e6d';
  ctx.font = '500 24px "PingFang SC", "Noto Serif SC", "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.fillText(bookTitle || '本地书籍', PAGE_CANVAS_W / 2, 82);

  ctx.strokeStyle = 'rgba(139, 126, 109, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(100, 106);
  ctx.lineTo(PAGE_CANVAS_W - 100, 106);
  ctx.stroke();

  ctx.fillStyle = '#7c7061';
  ctx.font = '500 24px "PingFang SC", sans-serif';
  ctx.fillText(`— ${pageNumber} / ${totalPages} —`, PAGE_CANVAS_W / 2, PAGE_CANVAS_H - 60);
}

function paginateText(rawText, title, id, coverStyle = 'linen') {
  const clean = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const paragraphs = clean.split('\n');
  const chapterRegex = /^\s*(第[一二三四五六七八九十百千万零〇0-9]+[章回节卷篇].*|Chapter\s+\d+.*)/i;

  const marginX = 104;
  const maxLineWidth = PAGE_CANVAS_W - marginX * 2;
  const lineHeight = 58;
  const maxLinesPerPage = 19;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  const bodyFont = '400 34px "Songti SC", "Noto Serif SC", "PingFang SC", serif';
  const headingFont = '700 42px "Songti SC", "Noto Serif SC", "PingFang SC", serif';

  const pages = [];
  const chapters = [];
  let currentLines = [];

  const pushPage = () => {
    if (currentLines.length > 0) {
      pages.push(currentLines);
      currentLines = [];
    }
  };

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
    const rawLine = paragraphs[pIdx].trim();
    if (!rawLine) {
      if (currentLines.length > 0 && currentLines.length < maxLinesPerPage - 1) {
        currentLines.push({ text: '', isHeading: false });
      }
      continue;
    }

    const isHeading = chapterRegex.test(rawLine);
    if (isHeading) {
      if (currentLines.length > 0) pushPage();
      chapters.push({ title: rawLine.slice(0, 32), page: pages.length + 1 });
      currentLines.push({ text: rawLine, isHeading: true });
      currentLines.push({ text: '', isHeading: false });
      continue;
    }

    mCtx.font = bodyFont;
    let lineBuf = '　　';
    for (let i = 0; i < rawLine.length; i += 1) {
      const ch = rawLine[i];
      const testLine = lineBuf + ch;
      if (mCtx.measureText(testLine).width > maxLineWidth && lineBuf.trim().length > 0) {
        currentLines.push({ text: lineBuf, isHeading: false });
        if (currentLines.length >= maxLinesPerPage) {
          pushPage();
        }
        lineBuf = ch;
      } else {
        lineBuf = testLine;
      }
    }
    if (lineBuf.trim().length > 0) {
      currentLines.push({ text: lineBuf, isHeading: false });
      if (currentLines.length >= maxLinesPerPage) {
        pushPage();
      }
    }
  }
  pushPage();

  if (pages.length === 0) {
    pages.push([{ text: '（空白文档）', isHeading: false }]);
  }
  if (chapters.length === 0) {
    chapters.push({ title: '正文开始', page: 1 });
  }

  return {
    id: id || `book-${Date.now()}`,
    coverStyle,
    type: 'txt',
    title,
    totalPages: pages.length,
    chapters,
    renderPageToCanvas: async (pageNum, canvas) => {
      canvas.width = PAGE_CANVAS_W;
      canvas.height = PAGE_CANVAS_H;
      const ctx = canvas.getContext('2d');
      paintPaperBase(ctx, title, pageNum, pages.length);

      const lines = pages[pageNum - 1] || [];
      let y = 182;
      ctx.textAlign = 'left';
      for (const item of lines) {
        if (item.isHeading) {
          ctx.font = headingFont;
          ctx.fillStyle = '#241b12';
          ctx.fillText(item.text, marginX, y);
          ctx.strokeStyle = 'rgba(176, 134, 68, 0.45)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(marginX, y + 18);
          ctx.lineTo(marginX + 140, y + 18);
          ctx.stroke();
          y += lineHeight * 1.3;
        } else {
          ctx.font = bodyFont;
          ctx.fillStyle = '#2c241c';
          ctx.fillText(item.text, marginX, y);
          y += lineHeight;
        }
      }
    }
  };
}

export function createBuiltInLibrary() {
  return [
    paginateText(SAMPLE_BOOK_1, '纸上光阴', 'sample-1', 'linen'),
    paginateText(SAMPLE_BOOK_2, '山海微风集', 'sample-2', 'leather'),
    paginateText(SAMPLE_BOOK_3, '木架藏书录', 'sample-3', 'velvet')
  ];
}

export async function parseLocalFile(file) {
  const lower = file.name.toLowerCase();
  const baseTitle = file.name.replace(/\.(txt|pdf)$/i, '');

  if (lower.endsWith('.txt')) {
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    if ((text.match(/\uFFFD/g) || []).length > 10) {
      try {
        text = new TextDecoder('gbk').decode(buffer);
      } catch {
        // 保持原文本
      }
    }
    return paginateText(text, baseTitle, `local-${Date.now()}`, 'kraft');
  }

  if (lower.endsWith('.pdf')) {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    const chapters = [];
    try {
      const outline = await pdfDoc.getOutline();
      if (outline && outline.length > 0) {
        for (const item of outline.slice(0, 60)) {
          let pageNum = 1;
          if (Array.isArray(item.dest)) {
            const pageIndex = await pdfDoc.getPageIndex(item.dest[0]);
            pageNum = pageIndex + 1;
          }
          chapters.push({ title: item.title || `第 ${pageNum} 页`, page: pageNum });
        }
      }
    } catch {
      // 忽略无目录 PDF
    }

    if (chapters.length === 0) {
      const step = Math.max(1, Math.ceil(totalPages / 10));
      for (let p = 1; p <= totalPages; p += step) {
        chapters.push({ title: `第 ${p} 页`, page: p });
      }
    }

    return {
      id: `pdf-${Date.now()}`,
      coverStyle: 'velvet',
      type: 'pdf',
      title: baseTitle,
      totalPages,
      chapters,
      destroy: () => pdfDoc.destroy?.(),
      renderPageToCanvas: async (pageNum, canvas) => {
        if (pageNum < 1 || pageNum > totalPages) {
          canvas.width = PAGE_CANVAS_W;
          canvas.height = PAGE_CANVAS_H;
          const ctx = canvas.getContext('2d');
          paintPaperBase(ctx, baseTitle, pageNum, totalPages);
          return;
        }
        const page = await pdfDoc.getPage(pageNum);
        const viewport0 = page.getViewport({ scale: 1 });
        const scale = Math.min(
          PAGE_CANVAS_W / viewport0.width,
          PAGE_CANVAS_H / viewport0.height
        );
        const viewport = page.getViewport({ scale });
        canvas.width = PAGE_CANVAS_W;
        canvas.height = PAGE_CANVAS_H;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#faf5ea';
        ctx.fillRect(0, 0, PAGE_CANVAS_W, PAGE_CANVAS_H);

        ctx.save();
        const offsetX = (PAGE_CANVAS_W - viewport.width) / 2;
        const offsetY = (PAGE_CANVAS_H - viewport.height) / 2;
        ctx.translate(offsetX, offsetY);
        await page.render({ canvasContext: ctx, viewport }).promise;
        ctx.restore();
      }
    };
  }

  throw new Error('仅支持 .txt 或 .pdf 格式电子书');
}

export class PageTexturePool {
  constructor(bookData, onTextureReady, maxSize = 24) {
    this.bookData = bookData;
    this.onTextureReady = onTextureReady;
    this.maxSize = maxSize;
    this.cache = new Map();
    this.pending = new Set();
  }

  getTexture(pageNum) {
    if (!this.bookData || pageNum < 1 || pageNum > this.bookData.totalPages) {
      return null;
    }

    if (this.cache.has(pageNum)) {
      const tex = this.cache.get(pageNum);
      this.cache.delete(pageNum);
      this.cache.set(pageNum, tex);
      return tex;
    }

    const canvas = document.createElement('canvas');
    canvas.width = PAGE_CANVAS_W;
    canvas.height = PAGE_CANVAS_H;
    const ctx = canvas.getContext('2d');
    paintPaperBase(ctx, this.bookData.title, pageNum, this.bookData.totalPages);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;

    this.cache.set(pageNum, texture);
    this.evictIfNeeded();

    if (!this.pending.has(pageNum)) {
      this.pending.add(pageNum);
      this.bookData
        .renderPageToCanvas(pageNum, canvas)
        .then(() => {
          texture.needsUpdate = true;
          this.pending.delete(pageNum);
          this.onTextureReady?.();
        })
        .catch(() => {
          this.pending.delete(pageNum);
        });
    }

    return texture;
  }

  evictIfNeeded() {
    while (this.cache.size > this.maxSize) {
      const oldestKey = this.cache.keys().next().value;
      const oldTex = this.cache.get(oldestKey);
      this.cache.delete(oldestKey);
      oldTex?.dispose();
    }
  }

  dispose() {
    for (const tex of this.cache.values()) {
      tex.dispose();
    }
    this.cache.clear();
    this.pending.clear();
  }
}
