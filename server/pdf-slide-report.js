const path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');

const MAX_REVIEW_PAGES = 20;
const PNG_LIMIT = 420 * 1024;
const PDFJS_ASSETS = path.dirname(require.resolve('pdfjs-dist/package.json'));

function imageCoverage(viewport, operators, OPS) {
  const size = 64;
  const canvas = createCanvas(size, size);
  const mask = canvas.getContext('2d');
  mask.scale(size / viewport.width, size / viewport.height);
  mask.transform(...viewport.transform);
  const { fnArray, argsArray } = operators;
  for (let index = 0; index < fnArray.length; index++) {
    const args = argsArray[index];
    switch (fnArray[index]) {
      case OPS.save: mask.save(); break;
      case OPS.restore: mask.restore(); break;
      case OPS.transform: mask.transform(...args); break;
      case OPS.paintFormXObjectBegin:
        mask.save();
        if (args[0]) mask.transform(...args[0]);
        if (args[1]) {
          const [left, bottom, right, top] = args[1];
          mask.beginPath();
          mask.rect(left, bottom, right - left, top - bottom);
          mask.clip();
        }
        break;
      case OPS.paintFormXObjectEnd: mask.restore(); break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
        mask.fillRect(0, 0, 1, 1);
        break;
      case OPS.paintImageXObjectRepeat: {
        const [, width, height, positions] = args;
        for (let i = 0; i < positions.length; i += 2) {
          mask.fillRect(positions[i], positions[i + 1], width, height);
        }
        break;
      }
      case OPS.paintInlineImageXObjectGroup:
        for (const item of args[1]) {
          mask.save();
          mask.transform(...item.transform);
          mask.fillRect(0, 0, 1, 1);
          mask.restore();
        }
        break;
    }
  }
  const pixels = mask.getImageData(0, 0, size, size).data;
  let covered = 0;
  for (let i = 3; i < pixels.length; i += 4) covered += pixels[i];
  return Math.round(covered * 100 / (size * size * 255));
}

async function renderPage(page, viewport, annotationMode) {
  for (const maxEdge of [1000, 720, 520, 320]) {
    const dimensions = page.getViewport({ scale: maxEdge / Math.max(viewport.width, viewport.height) });
    const canvas = createCanvas(Math.max(1, Math.ceil(dimensions.width)), Math.max(1, Math.ceil(dimensions.height)));
    await page.render({ canvas, viewport: dimensions, annotationMode, background: '#fff' }).promise;
    const image = await canvas.encode('png');
    if (image.length <= PNG_LIMIT) return image;
  }
  throw new Error('slide_image_too_large');
}

async function preparePdfSlideshow(bytes, deadline) {
  const { AnnotationMode, getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const timeLeft = Math.min(15_000, deadline - Date.now());
  if (timeLeft <= 0) throw new Error('slide_pdf_timeout');
  const document = getDocument({
    data: new Uint8Array(bytes),
    cMapUrl: path.join(PDFJS_ASSETS, 'cmaps') + '/',
    standardFontDataUrl: path.join(PDFJS_ASSETS, 'standard_fonts') + '/',
    wasmUrl: path.join(PDFJS_ASSETS, 'wasm') + '/',
    iccUrl: path.join(PDFJS_ASSETS, 'iccs') + '/',
    isEvalSupported: false,
    enableXfa: false,
    stopAtErrors: true
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void document.destroy().catch(() => {});
  }, timeLeft);
  try {
    const pdf = await document.promise;
    const total = pdf.numPages;
    if (!total) throw new Error('slide_pdf_empty');
    const reviewed = Math.min(total, MAX_REVIEW_PAGES);
    const pages = [];
    const attachments = [];
    for (let index = 0; index < reviewed; index++) {
      const number = reviewed === 1 ? 1 : Math.round(index * (total - 1) / (reviewed - 1)) + 1;
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const [textContent, operators] = await Promise.all([
        page.getTextContent(), page.getOperatorList({ annotationMode: AnnotationMode.DISABLE })
      ]);
      const text = textContent.items.map(item => item.str || '').join(' ').trim();
      const image = await renderPage(page, viewport, AnnotationMode.DISABLE);
      const stats = {
        page: number,
        textLength: Array.from(text.replace(/\s/gu, '')).length,
        imagePercent: imageCoverage(viewport, operators, OPS)
      };
      pages.push(stats);
      attachments.push(
        { text: JSON.stringify({ ...stats, extractedText: text.slice(0, 1500) }) },
        { inlineData: { mimeType: 'image/png', data: image.toString('base64') } }
      );
      page.cleanup();
    }
    return { attachments, pages, coverage: { reviewed, total } };
  } catch (error) {
    if (timedOut) throw new Error('slide_pdf_timeout');
    throw error;
  } finally {
    clearTimeout(timer);
    await document.destroy();
  }
}

module.exports = { preparePdfSlideshow };
