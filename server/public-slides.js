const { parseExpressionAt } = require('acorn');

const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
const MAX_PUBLISHED_SLIDES = 12;
const MAX_CANVA_SLIDES = 20;
const MAX_CANVA_CONTRIBUTION_SLIDES = 24;
const CANVA_EMBED_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
};
const CANVA_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const SLIDE_ID = '[a-zA-Z0-9_-]{8,160}';
const GOOGLE_SLIDES_PATH = new RegExp(`^/presentation/(?:u/\\d+/)?d/(e/)?(${SLIDE_ID})(?:/(?:edit|view|present|preview|pub|embed|htmlpresent))?/?$`);
const CANVA_HOSTS = new Set(['www.canva.com', 'canva.com']);
const CANVA_SHORT_HOSTS = new Set(['canva.link', 'www.canva.link']);
const CANVA_SHORT_SLUG = /^[a-zA-Z0-9_-]{1,160}$/;
const CANVA_DESIGN_PATH = /^\/(design\/[a-zA-Z0-9_-]{6,80}(?:\/[a-zA-Z0-9_-]{6,160})?)\/(?:view|watch|edit)\/?$/;

function slideError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

const inaccessible = () => slideError(422, 'slides_unavailable', '無法讀取投影片。請確認連結已開放公開檢視，或改用簡報 PDF。');
const canvaUnavailable = () => slideError(422, 'slides_unavailable',
  '無法開啟這個 Canva 分享連結。請在 Canva 建立新的「公開檢視連結」，或改用簡報 PDF。');

function parseSlidesLink(value, contentType) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;

  if (contentType === 'google-slides' && url.hostname === 'docs.google.com') {
    const match = GOOGLE_SLIDES_PATH.exec(url.pathname);
    if (!match) return null;
    const [, published, id] = match;
    const root = new URL(`https://docs.google.com/presentation/d/${published || ''}${id}/`);
    const resourceKey = url.searchParams.get('resourcekey');
    if (resourceKey && /^[\w-]{1,160}$/.test(resourceKey)) root.searchParams.set('resourcekey', resourceKey);
    return { root, published: Boolean(published) };
  }

  if (contentType !== 'canva') return null;
  const path = url.pathname.replace(/\/$/, '');
  if (CANVA_SHORT_HOSTS.has(url.hostname) && CANVA_SHORT_SLUG.test(path.slice(1))) {
    return { url: new URL(path, 'https://canva.link'), shortened: true };
  }
  if (!CANVA_HOSTS.has(url.hostname)) return null;
  if (path.startsWith('/d/') && CANVA_SHORT_SLUG.test(path.slice(3))) {
    return { url: new URL(path, 'https://www.canva.com'), shortened: true };
  }
  const design = CANVA_DESIGN_PATH.exec(path)?.[1];
  if (design) {
    const viewUrl = new URL(`/${design}/view`, 'https://www.canva.com');
    if (url.searchParams.get('mode') === 'preview') viewUrl.searchParams.set('mode', 'preview');
    return { url: viewUrl };
  }
  return null;
}

async function resolveCanvaLink(link, deadline) {
  if (!link.shortened) return link.url.href;
  const signal = downloadSignal(deadline);
  const visited = new Set();
  try {
    for (let hop = 0; hop < 4 && !visited.has(link.url.href); hop++) {
      visited.add(link.url.href);
      const response = await fetch(link.url, { signal, redirect: 'manual' });
      await response.body?.cancel();
      if (response.status === 429) {
        throw slideError(429, 'slides_rate_limited', 'Canva 暫時限制讀取，請稍後再試或改用簡報 PDF。');
      }
      const location = response.headers.get('location');
      if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
      const target = parseSlidesLink(new URL(location, link.url).href, 'canva');
      if (!target) break;
      if (!target.shortened) return target.url.href;
      link = target;
    }
  } catch (error) {
    if (signal.aborted) throw downloadTimeout();
    if (error.code === 'slides_rate_limited') throw error;
  }
  throw canvaUnavailable();
}

function sameCanvaDesign(expected, retrieved) {
  const requested = parseSlidesLink(expected, 'canva');
  const actual = parseSlidesLink(retrieved, 'canva');
  return Boolean(requested && actual && !requested.shortened && !actual.shortened &&
    requested.url.pathname.split('/')[2] === actual.url.pathname.split('/')[2]);
}

function canvaEmbedUrl(viewUrl) {
  const embed = new URL(viewUrl);
  embed.search = '?embed';
  return embed.href;
}

function canvaPageImage(image, designId) {
  if (!Number.isSafeInteger(image?.page) || image.page < 1 || typeof image.url !== 'string') return null;
  let url;
  try { url = new URL(image.url); } catch { return null; }
  if (url.origin !== 'https://media.canva.com' || url.username || url.password ||
      !/^\/v2\/(?:document-image|image)\//.test(url.pathname) ||
      !url.pathname.split('/').includes('id:' + designId) ||
      url.searchParams.get('page') !== String(image.page) ||
      !url.searchParams.has('signed') || !url.searchParams.has('csig') || !url.searchParams.has('osig')) return null;
  return { page: image.page, url };
}

function findCanvaPageImages(value, designId, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 7) return [];
  if (Array.isArray(value.images) && value.images.length) {
    const images = value.images.map(image => canvaPageImage(image, designId));
    if (images.every(Boolean)) {
      images.sort((left, right) => left.page - right.page);
      if (images.every((image, index) => image.page === index + 1)) return images;
    }
  }
  for (const child of Object.values(value)) {
    const images = findCanvaPageImages(child, designId, depth + 1);
    if (images.length) return images;
  }
  return [];
}

async function readCanvaSlideImages(viewUrl, deadline, priorityPages = []) {
  const link = parseSlidesLink(viewUrl, 'canva');
  if (!link || link.shortened) throw canvaUnavailable();
  const signal = downloadSignal(deadline);
  const designId = link.url.pathname.split('/')[2];
  try {
    const response = await fetch(canvaEmbedUrl(link.url), {
      signal, redirect: 'error', headers: { ...CANVA_EMBED_HEADERS, Accept: 'text/html' }
    });
    const html = (await readBytes(response, 4 * 1024 * 1024, 'text/html')).toString('utf8');
    const marker = /window\[['"]bootstrap['"]\]\s*=\s*JSON\.parse\(\s*(?=['"])/.exec(html);
    if (!marker) throw canvaUnavailable();
    // Read only the string literal passed to JSON.parse. Canva's scripts are never executed.
    const expression = parseExpressionAt(html, marker.index + marker[0].length, { ecmaVersion: 'latest' });
    if (expression.type !== 'Literal' || typeof expression.value !== 'string') throw canvaUnavailable();
    const images = findCanvaPageImages(JSON.parse(expression.value).page, designId);
    if (!images.length) throw canvaUnavailable();
    const reviewed = Math.min(images.length, priorityPages.length ? MAX_CANVA_CONTRIBUTION_SLIDES : MAX_CANVA_SLIDES);
    const sample = Array.from({ length: reviewed }, (_, index) =>
      images[reviewed === 1 ? 0 : Math.round(index * (images.length - 1) / (reviewed - 1))]);
    const imagesByPage = new Map(images.map(image => [image.page, image]));
    const selected = [...new Set([...priorityPages, ...sample.map(image => image.page)])]
      .filter(page => imagesByPage.has(page)).slice(0, reviewed).sort((a, b) => a - b)
      .map(page => imagesByPage.get(page));
    const attachments = [];
    for (let offset = 0; offset < selected.length; offset += 5) {
      const batch = await Promise.all(selected.slice(offset, offset + 5).map(async ({ page, url }) => {
        const image = await fetch(url, {
          signal, redirect: 'error', headers: { ...CANVA_EMBED_HEADERS, Accept: CANVA_IMAGE_TYPES.join(', ') }
        });
        const mimeType = image.headers.get('content-type')?.split(';')[0].trim();
        if (!CANVA_IMAGE_TYPES.includes(mimeType)) {
          await image.body?.cancel();
          throw canvaUnavailable();
        }
        const bytes = await readBytes(image, 512 * 1024, mimeType);
        return [{ text: `第 ${page} 張投影片` }, attachment(mimeType, bytes)];
      }));
      attachments.push(...batch.flat());
    }
    return { attachments, pages: selected.map(({ page }) => ({ page })), coverage: { reviewed, total: images.length } };
  } catch (error) {
    if (signal.aborted) throw downloadTimeout();
    if (error.code?.startsWith('slides_')) throw error;
    throw canvaUnavailable();
  }
}

const downloadTimeout = () => slideError(504, 'slides_timeout', '讀取投影片逾時，請稍後再試。');

function downloadSignal(deadline) {
  const remaining = Math.min(12_000, deadline - Date.now());
  if (remaining <= 0) throw downloadTimeout();
  return AbortSignal.timeout(remaining);
}

async function readBytes(response, limit, mimeType) {
  if (response.status === 429) {
    await response.body?.cancel();
    throw slideError(429, 'slides_rate_limited', '簡報平台暫時限制讀取，請稍後再試。');
  }
  if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0].trim() !== mimeType) {
    await response.body?.cancel();
    throw inaccessible();
  }
  const tooLarge = () => slideError(413, 'slides_too_large', '簡報太大。請縮小簡報後再試。');
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel();
    throw tooLarge();
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function fetchGoogle(url, signal) {
  for (let hops = 0; hops < 3; hops++) {
    const response = await fetch(url, { redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    if (!response.headers.has('location')) break;
    url = new URL(response.headers.get('location'), url);
    const googleHost = url.hostname === 'docs.google.com' || /^[\w-]+\.googleusercontent\.com$/.test(url.hostname);
    if (url.protocol !== 'https:' || !googleHost || url.username || url.password || url.port) break;
  }
  throw inaccessible();
}

function attachment(mimeType, bytes) {
  return { inlineData: { mimeType, data: bytes.toString('base64') } };
}

function pdfAttachment(bytes) {
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') throw inaccessible();
  return attachment('application/pdf', bytes);
}

function googleEndpoint(root, endpoint) {
  const url = new URL(endpoint, root);
  url.search = root.search;
  return url;
}

async function readGoogleSlides(link, deadline) {
  const signal = downloadSignal(deadline);
  try {
    if (!link.published) {
      try {
        const response = await fetchGoogle(googleEndpoint(link.root, 'export/pdf'), signal);
        return { attachments: [pdfAttachment(await readBytes(response, MAX_DOCUMENT_BYTES, 'application/pdf'))] };
      } catch (error) {
        if (error.code !== 'slides_unavailable') throw error;
      }
    }
    const response = await fetchGoogle(googleEndpoint(link.root, 'htmlpresent'), signal);
    const html = (await readBytes(response, 4 * 1024 * 1024, 'text/html')).toString('utf8');
    const sections = Array.from(html.matchAll(/<section\b[^>]*\bclass="slide-content"[^>]*>/gi));
    if (!sections.length) throw inaccessible();
    const sampledCount = Math.min(sections.length, MAX_PUBLISHED_SLIDES);
    const pages = Array.from({ length: sampledCount }, (_, index) =>
      sampledCount === 1 ? 0 : Math.round(index * (sections.length - 1) / (sampledCount - 1)));
    // The public HTML viewer exposes a signed image for each slide.
    const images = await Promise.all(pages.map(async page => {
      const imageUrl = sections[page][0].match(/background-image:\s*url\(([^)]+)\)/i)?.[1];
      if (!imageUrl) throw inaccessible();
      const url = new URL(imageUrl.replace(/&amp;/g, '&'), link.root);
      if (url.origin !== link.root.origin || url.username || url.password ||
          url.pathname !== link.root.pathname + 'viewpage') throw inaccessible();
      url.searchParams.set('showText', '1');
      const image = await readBytes(await fetchGoogle(url, signal), 1024 * 1024, 'image/png');
      return [{ text: `第 ${page + 1} 張投影片` }, attachment('image/png', image)];
    }));
    return { attachments: images.flat(), coverage: { reviewed: sampledCount, total: sections.length } };
  } catch (error) {
    if (signal.aborted) throw downloadTimeout();
    if (error.code?.startsWith('slides_')) throw error;
    throw inaccessible();
  }
}

module.exports = {
  parseSlidesLink, resolveCanvaLink, sameCanvaDesign, canvaEmbedUrl, readCanvaSlideImages, readGoogleSlides, pdfAttachment
};
