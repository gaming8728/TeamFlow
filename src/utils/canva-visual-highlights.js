async function createCanvaVisualReader() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', frameRate: { ideal: 60, max: 60 } },
    audio: false, preferCurrentTab: true, selfBrowserSurface: 'include',
    monitorTypeSurfaces: 'exclude', surfaceSwitching: 'exclude'
  });
  const track = stream.getVideoTracks()[0];
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let area;
  let previousTime = -1;
  let probeFrame = -1;
  let probeResult;
  let result;
  let frames = 0;
  let presentedFrame = 0;
  let frameRequest;
  const stop = () => {
    if (frameRequest !== undefined) video.cancelVideoFrameCallback(frameRequest);
    for (const item of stream.getTracks()) item.stop();
    video.srcObject = null;
  };

  function readPixels(x, y, width, height, sampleWidth, sampleHeight) {
    if (canvas.width !== sampleWidth) canvas.width = sampleWidth;
    if (canvas.height !== sampleHeight) canvas.height = sampleHeight;
    context.drawImage(video, x * video.videoWidth / innerWidth, y * video.videoHeight / innerHeight,
      width * video.videoWidth / innerWidth, height * video.videoHeight / innerHeight, 0, 0, sampleWidth, sampleHeight);
    return context.getImageData(0, 0, sampleWidth, sampleHeight).data;
  }

  // Confirm the chooser selected this tab by reading a temporary marker drawn only here.
  async function verifyTab() {
    const badge = document.createElement('div');
    Object.assign(badge.style, {
      position: 'fixed', top: '0', right: '0', zIndex: '2147483647', width: '28px', height: '12px',
      pointerEvents: 'none', background: 'linear-gradient(90deg, #20f050 50%, #ff2180 50%)'
    });
    document.body.append(badge);
    try {
      for (let attempt = 0; attempt < 16 && track.readyState === 'live'; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 30));
        const left = readPixels(innerWidth - 23, 4, 3, 3, 1, 1);
        const right = readPixels(innerWidth - 8, 4, 3, 3, 1, 1);
        if (left[1] > 175 && left[0] < 95 && right[0] > 175 && right[1] < 95) return;
      }
      throw new Error('請在分享視窗選擇目前這個 Canva 分頁。');
    } finally {
      badge.remove();
    }
  }

  try {
    if (!track || track.getSettings().displaySurface !== 'browser' || !context) {
      throw new Error('請分享 Canva 瀏覽器分頁。');
    }
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    await verifyTab();
    if (video.requestVideoFrameCallback) {
      const countFrame = () => {
        presentedFrame++;
        frameRequest = video.requestVideoFrameCallback(countFrame);
      };
      frameRequest = video.requestVideoFrameCallback(countFrame);
    }
  } catch (error) {
    stop();
    throw error;
  }

  function setArea(box) {
    area = { ...box, viewportWidth: innerWidth, viewportHeight: innerHeight };
    previousTime = -1;
    result = undefined;
    probeFrame = -1;
  }

  function probe() {
    if (!active()) return null;
    const frame = frameRequest === undefined ? video.currentTime : presentedFrame;
    if (probeFrame === frame) return probeResult;
    probeFrame = frame;
    const pixels = readPixels(area.x, area.y, area.width, area.height, 96, 54);
    let fingerprint = 2166136261;
    for (let index = 0; index < pixels.length; index += 4) {
      fingerprint = Math.imul(fingerprint ^ ((pixels[index] >> 4) << 8 | (pixels[index + 1] >> 4) << 4 | pixels[index + 2] >> 4), 16777619);
    }
    probeResult = { frame, fingerprint };
    return probeResult;
  }

  function read() {
    if (!area || track.readyState !== 'live' || !video.videoWidth ||
        area.viewportWidth !== innerWidth || area.viewportHeight !== innerHeight) return null;
    const time = frameRequest === undefined ? video.currentTime : presentedFrame;
    if (time === previousTime) return result;
    previousTime = time;
    const width = 384;
    const height = Math.max(80, Math.min(384, Math.round(width * area.height / area.width)));
    const pixels = readPixels(area.x, area.y, area.width, area.height, width, height);
    const mask = new Uint8Array(width * height);
    let fingerprint = 2166136261;
    for (let index = 0; index < mask.length; index++) {
      const offset = index * 4;
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      // Canva's lavender fills and violet strokes have blue above red, with both above green.
      if (blue >= 179 && green >= 32 && green <= 232 && red >= 95 &&
          blue - red >= 9 && red - green >= 12 && blue - green >= 31) mask[index] = 1;
      if (index % 11 === 0) {
        fingerprint = Math.imul(fingerprint ^ ((red >> 4) << 8 | (green >> 4) << 4 | blue >> 4), 16777619);
      }
    }
    const regions = [];
    const queue = new Int32Array(mask.length);
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start]) continue;
      let head = 0;
      let size = 1;
      let left = width;
      let right = 0;
      let top = height;
      let bottom = 0;
      queue[0] = start;
      mask[start] = 0;
      while (head < size) {
        const index = queue[head++];
        const x = index % width;
        const y = Math.floor(index / width);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        if (x > 0 && mask[index - 1]) { queue[size++] = index - 1; mask[index - 1] = 0; }
        if (x < width - 1 && mask[index + 1]) { queue[size++] = index + 1; mask[index + 1] = 0; }
        if (mask[index - width]) { queue[size++] = index - width; mask[index - width] = 0; }
        if (mask[index + width]) { queue[size++] = index + width; mask[index + width] = 0; }
      }
      const regionWidth = right - left + 1;
      const regionHeight = bottom - top + 1;
      const density = size / (regionWidth * regionHeight);
      const outline = regionWidth >= 14 && regionHeight >= 9 &&
        size >= (regionWidth + regionHeight) * 1.25 && density >= 0.035;
      if (regionWidth < 7 || regionHeight < 4 || size < 27 ||
          (density < 0.19 && !outline) || regionWidth * regionHeight > width * height * 0.96) continue;
      regions.push({ size, left: Math.floor(left * 100 / width), top: Math.floor(top * 100 / height),
        right: Math.ceil((right + 1) * 100 / width), bottom: Math.ceil((bottom + 1) * 100 / height) });
    }
    regions.sort((a, b) => b.size - a.size);
    result = { frame: ++frames, fingerprint, regions: regions.slice(0, 12).map(({ left, top, right, bottom }) =>
      ({ left, top, right, bottom })) };
    return result;
  }

  const active = () => Boolean(area && track.readyState === 'live' && video.videoWidth &&
    area.viewportWidth === innerWidth && area.viewportHeight === innerHeight);
  return { setArea, probe, read, stop, active, track };
}
