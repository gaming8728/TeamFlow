const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
const MAX_PUBLISHED_SLIDES = 12;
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

module.exports = { parseSlidesLink, resolveCanvaLink, sameCanvaDesign, readGoogleSlides, pdfAttachment };
