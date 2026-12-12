export function isCanvaPreviewImageUrl(value) {
  return typeof value === 'string' && value.length <= 4096 &&
    /^https:\/\/(?:[a-z0-9-]+\.)*canva\.com\/[^\s\\]+$/i.test(value);
}
