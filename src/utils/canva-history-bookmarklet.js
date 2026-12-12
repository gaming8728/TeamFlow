function syncCanvaHistory(importPage, createVisualReader) {
  const design = /^\/design\/([\w-]{6,80})\//.exec(location.pathname);
  if (!['https://www.canva.com', 'https://canva.com'].includes(location.origin) || !design) {
    alert('請在 Canva 開啟設計與「版本紀錄」，再點擊書籤。');
    return;
  }
  if (document.getElementById('teamflow-canva-sync')) return;
  const destination = new URL(importPage);
  const datePattern = /(?:\d{4}[-/.年]\s*\d{1,2}[-/.月]\s*\d{1,2}日?|\d{1,2}月\s*\d{1,2}日|今天|昨天|today|yesterday|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2})[^\n]{0,22}?(?:(?:上午|下午)\s*)?\d{1,2}:\d{2}(?:\s*[AP]M)?/i;
  const rowSelector = '[role="option"],[role="listitem"],[role="row"],li,button,[role="button"]';
  const selectedVersion = '[aria-selected="true"],[aria-current]:not([aria-current="false"]),[aria-pressed="true"],[data-selected="true"],[data-state="selected"],[data-state="active"]';
  const markerAttributes = ['data-change-highlight', 'data-highlighted-change', 'data-version-change', 'data-change-type'];
  const changeMarkers = markerAttributes.map(attribute => `[${attribute}]`).join(',') + ',[aria-label],[title],svg title';
  const changeLabel = /^(?:(?:changed|edited|added|removed|modified) (?:object|element|text|image|page|slide)|change highlight|修改物件|修改的物件|(?:已)?(?:新增|移除|刪除|修改|變更)的?(?:物件|元素|文字|圖片|頁面)|變更亮點)(?:$|[:：，,\s])/i;
  const toggleLabel = /^(?:highlight changes|show changes|(?:影片|投影片)?亮點變更|顯示變更(?:亮點)?|變更亮點|修改物件亮點|醒目提示變更|突出顯示變更)$/i;
  const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
  const nextPaint = () => new Promise(resolve => {
    const timeout = setTimeout(resolve, 120);
    requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timeout); resolve(); }));
  });
  const normalize = value => (value || '').replace(/\s+/g, ' ').trim();
  const visible = element => Boolean(element?.getClientRects().length)
    && getComputedStyle(element).visibility !== 'hidden' && !element.closest('[aria-hidden="true"]');
  const textOf = element => element.innerText || element.getAttribute('aria-label') || '';
  const panel = document.createElement('section');
  panel.id = 'teamflow-canva-sync';
  panel.setAttribute('aria-label', '同步 Canva 版本紀錄');
  Object.assign(panel.style, {
    position: 'fixed', top: '16px', left: '16px', width: 'min(430px, calc(100vw - 32px))',
    zIndex: '2147483647', background: '#fff', color: '#181c1d', border: '1px solid #9aa9a6',
    borderRadius: '12px', padding: '16px', font: '15px/1.5 system-ui', boxSizing: 'border-box',
    boxShadow: '0 8px 30px #0004'
  });
  const title = document.createElement('strong');
  title.textContent = '同步 Canva 版本紀錄';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const actions = document.createElement('div');
  Object.assign(actions.style, { display: 'flex', gap: '8px', flexWrap: 'wrap' });
  panel.append(title, status, actions);
  document.body.append(panel);
  let closed = false;
  let cancelSelection = null;
  let outlineSample = null;
  const stop = () => {
    closed = true;
    cancelSelection?.();
    panel.remove();
  };

  function button(label, run) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    Object.assign(element.style, {
      color: '#064e49', background: '#edf6f5', border: '1px solid #9aa9a6',
      borderRadius: '6px', padding: '5px 8px', cursor: 'pointer', font: 'inherit'
    });
    element.addEventListener('click', run);
    actions.append(element);
    return element;
  }

  function toMinute(timestamp, datetime) {
    if (/^\d{4}-\d{2}-\d{2}T/.test(datetime || '')) {
      const value = Date.parse(datetime);
      if (Number.isFinite(value)) return Math.floor(value / 60_000);
    }
    const match = /^(?:(\d{4})年\s*)?(\d{1,2})月\s*(\d{1,2})日.*?(上午|下午)?\s*(\d{1,2}):(\d{2})/.exec(timestamp);
    if (!match) return null;
    const [, year, month, day, half, hours, minutes] = match;
    const hour = half ? Number(hours) % 12 + (half === '下午' ? 12 : 0) : Number(hours);
    if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31 ||
        hour > 23 || Number(minutes) > 59 || (half && (Number(hours) < 1 || Number(hours) > 12))) return null;
    // Use a fixed reference year for labels where Canva omits the year, solely for comparing nearby times.
    return Math.floor(Date.UTC(Number(year || 2000), Number(month) - 1, Number(day), hour, Number(minutes)) / 60_000);
  }

  function collect(scope) {
    const candidates = new Map();
    for (const row of scope.querySelectorAll(rowSelector)) {
      if (!visible(row) || row.closest('#teamflow-canva-sync')) continue;
      const time = row.querySelector('time,[datetime]');
      const rowText = textOf(row);
      if (new Set([...rowText.matchAll(new RegExp(datePattern.source, 'gi'))].map(match => normalize(match[0]))).size > 1) continue;
      const timestamp = normalize(textOf(time || row).match(datePattern)?.[0] || rowText.match(datePattern)?.[0]);
      if (!timestamp || timestamp.length > 120) continue;
      const names = new Set();
      for (const element of row.querySelectorAll('[data-author], img[alt], [role="img"][aria-label]')) {
        if (!visible(element)) continue;
        const name = normalize(element.getAttribute('data-author') || element.getAttribute('alt') || element.getAttribute('aria-label'))
          .replace(/(?:的頭像|['’]s avatar)$/i, '').trim();
        if (name && !/^(?:頭像|avatar|user|使用者|Canva)$/i.test(name)) names.add(name);
      }
      if (!names.size) {
        const rawTimestamp = rowText.match(datePattern)?.[0] || timestamp;
        const labels = rowText.replace(rawTimestamp, '').split(/[\n·]/).map(normalize).filter(label =>
          /[\p{L}]/u.test(label) && !/^(?:現在|目前的版本|版本紀錄|目前版本|Current version|Version history|命名版本|更多|還原|More options|Restore|Named version)$/i.test(label));
        if (labels.length === 1) names.add(labels[0]);
      }
      const name = names.size === 1 ? names.values().next().value : '';
      candidates.set(row, { timestamp, author: name.length <= 160 ? name : '', minute: toMinute(timestamp, time?.getAttribute('datetime')) });
    }
    // Prefer the dated row over nested buttons used for each row's actions.
    return Array.from(candidates.entries()).filter(([row]) => {
      const outer = row.parentElement?.closest(rowSelector);
      return !outer || !candidates.has(outer);
    });
  }

  const recordKey = record => JSON.stringify([record.timestamp, record.author, record.minute]);

  const pageSelector = '[data-page-number],[data-slide-number],[data-page-index],[data-slide-index],[aria-label*="page" i],[aria-label*="slide" i],[aria-label*="第"]';

  function pageNumber(node) {
    for (let pageNode = node.closest(pageSelector); pageNode; pageNode = pageNode.parentElement?.closest(pageSelector)) {
      const direct = pageNode.getAttribute('data-page-number') || pageNode.getAttribute('data-slide-number') ||
        pageNode.getAttribute('aria-label')?.match(/(?:第\s*(\d+)\s*[頁页張张]|(?:slide|page)\s+(\d+))/i)?.slice(1).find(Boolean);
      const index = pageNode.getAttribute('data-page-index') ?? pageNode.getAttribute('data-slide-index');
      const number = direct ? Number(direct) : index !== null && /^\d+$/.test(index) ? Number(index) + 1 : 0;
      if (Number.isInteger(number) && number >= 1 && number <= 1000) return number;
    }
    return null;
  }

  function outlineStyle(node) {
    if (node.matches('canvas')) return null;
    const style = getComputedStyle(node);
    if (node instanceof SVGElement && style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0) return ['stroke', style.stroke, style.strokeWidth];
    if (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) return ['outline', style.outlineColor, style.outlineWidth];
    if (style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) > 0) return ['border', style.borderTopColor, style.borderTopWidth];
    return null;
  }

  function highlightedObjects(scope) {
    const found = new Map();
    const nodes = document.querySelectorAll(outlineSample ? `${changeMarkers},${CSS.escape(outlineSample.tag)}` : changeMarkers);
    for (const entry of nodes) {
      const node = entry.localName === 'title' ? entry.parentElement : entry;
      if (!node || scope.contains(node) || panel.contains(node) ||
          node.closest('[role="switch"],[role="menu"],[role="tooltip"]')) continue;
      const label = normalize(node.getAttribute('aria-label') || node.getAttribute('title') || node.querySelector(':scope > title')?.textContent);
      const marker = markerAttributes.some(attribute => {
        const value = node.getAttribute(attribute);
        return value !== null && !/^(?:false|none|unchanged)$/i.test(value);
      });
      const potentialSample = outlineSample?.tag === node.localName && node.parentElement &&
        (node.parentElement.localName === outlineSample.parentTag) && pageNumber(node) !== null;
      if (!marker && !changeLabel.test(label) && !potentialSample) continue;
      if (!visible(node)) continue;
      const sampled = potentialSample && JSON.stringify(outlineStyle(node)) === outlineSample.style;
      if (!marker && !changeLabel.test(label) && !sampled) continue;
      const page = pageNumber(node);
      const explicit = normalize(node.getAttribute('data-object-label') || node.getAttribute('data-change-label'));
      const description = normalize(explicit || (changeLabel.test(label) ? label.replace(changeLabel, '') :
        (marker || sampled) && page !== null && !/^(?:第\s*\d+|(?:slide|page)\s+\d+)/i.test(label) ? label : '') ||
        (!(node.matches('button,a,[role="button"]')) && (marker || sampled) ? normalize(node.innerText || '') : '')).slice(0, 120);
      if (!description && page === null) continue;
      const item = { page, label: description };
      found.set(JSON.stringify(item), { item, node });
      if (found.size >= 12) break;
    }
    return [...found.values()];
  }

  function enableHighlights(scope) {
    const toggles = [...document.querySelectorAll('[role="switch"],[role="checkbox"],input[type="checkbox"],button[aria-pressed]')].filter(node =>
      visible(node) && !panel.contains(node) && toggleLabel.test(normalize(node.getAttribute('aria-label') ||
        node.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ') ||
        [...(node.labels || [])].map(label => textOf(label)).join(' ') || textOf(node))));
    const local = toggles.filter(node => scope.contains(node));
    const toggle = local.length === 1 ? local[0] : toggles.length === 1 ? toggles[0] : null;
    if (!toggle) return;
    if (toggle.getAttribute('aria-checked') === 'false' || toggle.getAttribute('aria-pressed') === 'false' ||
        (toggle instanceof HTMLInputElement && !toggle.checked)) toggle.click();
    return true;
  }

  function previewAction(scope, row) {
    const action = row.matches('button,[role="option"],[role="button"]') ? row
      : [...row.querySelectorAll('button,[role="button"],[role="option"]')].find(control =>
        datePattern.test(control.getAttribute('aria-label') || textOf(control)));
    if (!(action instanceof HTMLElement) || !action.isConnected || !scope.contains(action) ||
        action.matches('[disabled],[aria-disabled="true"],[aria-haspopup],button[type="submit"]') ||
        (action instanceof HTMLButtonElement && action.form && action.type === 'submit') ||
        /restore|恢復|還原|復原|make a copy|建立副本/i.test(action.getAttribute('aria-label') || action.getAttribute('title') || '')) return null;
    return action;
  }

  async function readVersion(scope, row, interrupted, versionList) {
    const action = previewAction(scope, row);
    if (!action) return [];
    const wasSelected = row.matches(selectedVersion) || action.matches(selectedVersion);
    const baseline = highlightedObjects(versionList);
    const signatureOf = matches => JSON.stringify(matches.map(match => match.item));
    const original = signatureOf(baseline);
    const previousNodes = new Set(baseline.map(match => match.node));
    let revision = 0;
    let observedRevision = -1;
    let latest = baseline;
    let settled = '';
    let settledAt = 0;
    const watcher = new MutationObserver(changes => {
      if (changes.some(change => !panel.contains(change.target))) revision++;
    });
    watcher.observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'aria-label', 'aria-selected', 'aria-current', 'title',
        'aria-busy', 'data-state', 'data-selected', 'stroke', ...markerAttributes]
    });
    const started = performance.now();
    try {
      if (!wasSelected) action.click();
      while (!interrupted() && scope.isConnected && performance.now() - started < 900) {
        await delay(22);
        if (interrupted() || !scope.isConnected) break;
        if (revision !== observedRevision) {
          latest = highlightedObjects(versionList);
          observedRevision = revision;
        }
        const signature = signatureOf(latest);
        const changed = signature !== original;
        const selected = (row.isConnected && row.matches(selectedVersion)) || (action.isConnected && action.matches(selectedVersion));
        const freshNodes = latest.some(match => !previousNodes.has(match.node));
        // Some versions redraw the preview without setting aria-selected on the list entry.
        if (latest.length && (wasSelected || (selected && (changed || freshNodes)) || (changed && revision > 0))) {
          if (signature === settled && performance.now() - settledAt >= 30) return latest.map(match => match.item);
          if (signature !== settled) {
            settled = signature;
            settledAt = performance.now();
          }
        } else {
          settled = '';
        }
      }
    } finally {
      watcher.disconnect();
    }
    return [];
  }

  async function readVisualVersion(scope, row, interrupted, reader) {
    const action = previewAction(scope, row);
    const baseline = reader.read();
    if (!action || !baseline) return [];
    const selected = row.matches(selectedVersion) || action.matches(selectedVersion);
    if (!selected) action.click();
    let stable;
    const started = performance.now();
    while (!interrupted() && scope.isConnected && performance.now() - started < 550) {
      await delay(18);
      const image = reader.read();
      if (!image || interrupted()) break;
      if (!selected && image.fingerprint === baseline.fingerprint) continue;
      if (image.fingerprint === stable?.fingerprint && (image.frame !== stable.frame || performance.now() - stable.at > 50)) {
        const activePage = document.querySelector('[data-page-number][aria-current="page"],[data-slide-index][aria-selected="true"],[aria-current="page"][aria-label*="page" i]');
        const page = activePage ? pageNumber(activePage) : null;
        return image.regions.map(region => ({
          page, visual: true,
          label: `疑似紫色亮點 · 左 ${region.left}%、上 ${region.top}%，寬 ${region.width}%、高 ${region.height}%`
        }));
      }
      if (image.fingerprint !== stable?.fingerprint) stable = { ...image, at: performance.now() };
    }
    return [];
  }

  function findScope() {
    const headings = document.querySelectorAll('h1,h2,h3,h4,[role="heading"],[role="dialog"][aria-label],aside[aria-label],[aria-label="版本紀錄"],[aria-label="Version history" i]');
    for (const heading of headings) {
      if (!visible(heading) || !/^(版本紀錄|版本記錄|版本歷史|版本历史|版本记录|version history)$/i.test(
        normalize(heading.getAttribute('aria-label') || textOf(heading)))) continue;
      for (let node = heading.parentElement, depth = 0; node && node !== document.body && depth < 5; node = node.parentElement, depth++) {
        if (collect(node).length) return node;
      }
    }
    return null;
  }

  function scrollBox(scope) {
    const options = [scope, ...scope.querySelectorAll('div,section,ul,[role="list"],[role="listbox"]')];
    return options.find(node => visible(node) && node.scrollHeight > node.clientHeight + 2 &&
      /auto|scroll|overlay/.test(getComputedStyle(node).overflowY) && collect(node).length);
  }

  function chooseSection() {
    status.textContent = '請點一下 Canva 版本清單中的一筆紀錄，讓書籤辨識清單位置。';
    const select = event => {
      if (!(event.target instanceof Element) || panel.contains(event.target)) return;
      const picked = event.target.closest(rowSelector);
      const options = [];
      for (let node = picked?.parentElement, depth = 0; node && node !== document.body && depth < 5; node = node.parentElement, depth++) {
        if (collect(node).length) options.push(node);
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const scope = options.find(node => scrollBox(node)) || options[0];
      if (scope) {
        cancelSelection();
        void scan(scope);
      } else {
        status.textContent = '找不到有日期的版本。請先打開 Canva 的「版本紀錄」，再點清單中的一筆。';
      }
    };
    const events = ['pointerdown', 'click'];
    const stopPointer = event => {
      if (event.target instanceof Element && !panel.contains(event.target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    document.addEventListener(events[0], stopPointer, true);
    document.addEventListener(events[1], select, true);
    cancelSelection = () => {
      document.removeEventListener(events[0], stopPointer, true);
      document.removeEventListener(events[1], select, true);
      cancelSelection = null;
    };
  }

  function chooseOutline(scope, snapshot) {
    status.textContent = '請先在 Canva 開啟一筆有變更的版本並打開「顯示變更」，再直接點投影片上的亮點外框。';
    const pick = event => {
      if (panel.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const list = scrollBox(scope) || scope;
      const { clientX: x, clientY: y } = event;
      const nearEdge = node => {
        const box = node.getBoundingClientRect();
        const tolerance = 6;
        return box.width > 0 && box.height > 0 && x >= box.left - tolerance && x <= box.right + tolerance &&
          y >= box.top - tolerance && y <= box.bottom + tolerance &&
          Math.min(Math.abs(x - box.left), Math.abs(x - box.right), Math.abs(y - box.top), Math.abs(y - box.bottom)) <= tolerance;
      };
      const targets = document.elementsFromPoint(x, y);
      const overlays = [...document.querySelectorAll('svg rect,svg path,svg polygon,[style*="outline"],[style*="border"]')]
        .filter(node => !targets.includes(node) && nearEdge(node));
      const candidates = [...overlays, ...targets];
      for (const node of candidates) {
        if (list.contains(node) || panel.contains(node) || !node.parentElement || pageNumber(node) === null) continue;
        if (!visible(node) || !nearEdge(node)) continue;
        const style = outlineStyle(node);
        if (!style) continue;
        outlineSample = { tag: node.localName, parentTag: node.parentElement.localName, style: JSON.stringify(style) };
        cancelSelection();
        void scan(scope, snapshot);
        return;
      }
      status.textContent = '這個位置沒有可辨識的亮點外框。請點亮點邊線；若亮點畫在 Canva 畫布內，可回任務使用「比較前後截圖」。';
    };
    document.addEventListener('click', pick, true);
    cancelSelection = () => {
      document.removeEventListener('click', pick, true);
      cancelSelection = null;
    };
  }

  async function chooseVisualArea(scope, snapshot) {
    cancelSelection?.();
    actions.replaceChildren();
    button('取消', stop);
    status.textContent = '請在分享視窗選擇目前的 Canva 分頁。畫面只在瀏覽器內辨識。';
    let reader;
    try {
      reader = await createVisualReader();
      if (closed) { reader.stop(); return; }
    } catch (error) {
      if (closed) return;
      status.textContent = error.name === 'NotAllowedError' ? '未取得分頁畫面。請重新選擇 Canva 分頁，或改用原本的亮點讀取。'
        : (error.message || '瀏覽器無法讀取分頁畫面。');
      button('重試辨識紫色亮點', () => void chooseVisualArea(scope, snapshot));
      button('回到版本清單', () => void scan(scope));
      return;
    }
    Object.assign(panel.style, { top: 'auto', left: 'auto', right: '12px', bottom: '12px', width: 'min(305px, calc(100vw - 24px))' });
    status.textContent = '請用滑鼠框選整張投影片。框選範圍請避開版本側欄、縮圖列和這個工具。';
    const overlay = document.createElement('div');
    Object.assign(overlay.style, { position: 'fixed', inset: '0', zIndex: '2147483646', cursor: 'crosshair', touchAction: 'none' });
    const outline = document.createElement('div');
    Object.assign(outline.style, { position: 'absolute', border: '2px solid #1bab8e', pointerEvents: 'none' });
    overlay.append(outline);
    document.body.append(overlay);
    let start;
    const rectangle = event => ({
      x: Math.min(start.x, event.clientX), y: Math.min(start.y, event.clientY),
      width: Math.abs(event.clientX - start.x), height: Math.abs(event.clientY - start.y)
    });
    const cleanup = () => {
      overlay.remove();
      reader.track.removeEventListener('ended', stop);
      cancelSelection = null;
    };
    reader.track.addEventListener('ended', stop, { once: true });
    cancelSelection = () => { cleanup(); reader.stop(); };
    overlay.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      start = { x: event.clientX, y: event.clientY };
      overlay.setPointerCapture(event.pointerId);
    });
    overlay.addEventListener('pointermove', event => {
      if (!start) return;
      const { x, y, width, height } = rectangle(event);
      Object.assign(outline.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
    });
    overlay.addEventListener('pointerup', async event => {
      if (!start) return;
      const box = rectangle(event);
      start = null;
      if (box.width < 120 || box.height < 70) {
        status.textContent = '框選範圍太小，請重新框選整張投影片。';
        return;
      }
      const panelBox = panel.getBoundingClientRect();
      if (box.x + box.width > panelBox.left && box.y + box.height > panelBox.top &&
          box.x < panelBox.right && box.y < panelBox.bottom) {
        status.textContent = '框選範圍碰到工具視窗，請縮小到投影片畫面。';
        return;
      }
      cleanup();
      cancelSelection = reader.stop;
      reader.setArea(box);
      await nextPaint();
      if (closed) { reader.stop(); return; }
      void scan(scope, snapshot, true, reader);
    });
  }

  async function scan(scope, prior = null, stopIfUnsupported = true, reader = null) {
    const includeHighlights = Boolean(prior);
    actions.replaceChildren();
    let finish = false;
    let unsupported = false;
    let attempts = 0;
    button(includeHighlights ? '停止並保留目前結果' : '取消', includeHighlights ? () => { finish = true; } : stop);
    const scroller = scrollBox(scope);
    const original = scroller?.scrollTop;
    const records = new Map(prior?.records.map(record => [recordKey(record), record]));
    let highlighted = prior?.records.filter(record => record.highlights?.length).length || 0;
    const encoder = new TextEncoder();
    let payloadBytes = encoder.encode(JSON.stringify(prior?.records || [])).length;
    const versionList = scroller || scope;
    const interrupted = () => closed || finish || Boolean(reader && !reader.active());
    const toggleDetected = includeHighlights && enableHighlights(scope);
    const capture = async () => {
      for (const [row, record] of collect(scroller || scope)) {
        const key = recordKey(record);
        if (!records.has(key)) {
          const recordBytes = encoder.encode(JSON.stringify(record)).length + 1;
          if (records.size >= 1000 || payloadBytes + recordBytes >= 210 * 1024) continue;
          records.set(key, record);
          payloadBytes += recordBytes;
        }
        const saved = records.get(key);
        if (includeHighlights && saved.highlights === undefined && row.isConnected && !interrupted()) {
          status.textContent = `正在預覽 ${saved.timestamp}，已取得 ${highlighted} 筆版本的亮點…`;
          const items = reader
            ? await readVisualVersion(scope, row, interrupted, reader)
            : await readVersion(scope, row, interrupted, versionList);
          attempts++;
          const bytes = encoder.encode(JSON.stringify(items)).length + 14;
          if (!interrupted() && payloadBytes + bytes < 210 * 1024) {
            saved.highlights = items;
            payloadBytes += bytes;
            if (items.length) highlighted++;
          }
          if (stopIfUnsupported && attempts >= 4 && !highlighted) {
            unsupported = true;
            finish = true;
            break;
          }
        }
      }
      if (!includeHighlights) status.textContent = `正在整理版本清單，已辨識 ${records.size} 筆…`;
    };
    let reachedEnd = !scroller;
    try {
      if (scroller) {
        scroller.scrollTo({ top: 0, behavior: 'instant' });
        await nextPaint();
        let stable = 0;
        const started = performance.now();
        while (!interrupted() && scope.isConnected && (includeHighlights || records.size < 1000) &&
            performance.now() - started < (includeHighlights ? 600_000 : 45_000)) {
          await capture();
          if (interrupted() || !scope.isConnected) break;
          const oldHeight = scroller.scrollHeight;
          const atEnd = scroller.scrollTop + scroller.clientHeight >= oldHeight - 3;
          if (!atEnd) scroller.scrollTo({ top: scroller.scrollTop + Math.max(1, scroller.clientHeight * 0.7), behavior: 'instant' });
          if (atEnd) await delay(150);
          else await nextPaint();
          stable = atEnd && scroller.scrollHeight === oldHeight ? stable + 1 : 0;
          if (stable >= 2) {
            await capture();
            reachedEnd = true;
            break;
          }
        }
      } else {
        await capture();
      }
    } finally {
      if (scroller) scroller.scrollTo({ top: original, behavior: 'instant' });
      if (reader) {
        reader.stop();
        cancelSelection = null;
      }
    }
    if (closed) return;
    if (!records.size) {
      status.textContent = '找不到可讀取的版本。請確認已開啟 Canva「版本紀錄」。';
      actions.replaceChildren();
      button('手動選擇清單', chooseSection);
      button('關閉', stop);
      return;
    }
    const snapshot = {
      version: 1, importId: crypto.randomUUID(), designId: design[1],
      reachedEnd: Boolean(prior?.reachedEnd || reachedEnd), records: Array.from(records.values())
    };
    status.textContent = `讀到 ${records.size} 筆版本。${snapshot.reachedEnd ? '' : '清單尚未讀到末尾。'}`;
    if (includeHighlights && !highlighted) {
      status.textContent += `已試讀 ${attempts} 筆，這次未取得可辨識的亮點。${unsupported ? '已停止逐筆等待。' : ''}${toggleDetected ? '' : '請確認已開啟「影片亮點變更」。'}`;
    } else if (includeHighlights) {
      status.textContent += `其中 ${highlighted} 筆取得亮點，其餘尚無亮點證據。`;
    }
    actions.replaceChildren();
    if (!includeHighlights) button('逐筆讀取變更亮點', () => void scan(scope, snapshot));
    if (createVisualReader && navigator.mediaDevices?.getDisplayMedia) {
      button('從分頁畫面辨識紫色亮點', () => void chooseVisualArea(scope, {
        ...snapshot, records: snapshot.records.map(({ timestamp, author, minute, highlights }) => ({
          timestamp, author, minute, ...(highlights?.some(item => !item.visual) ? { highlights } : {})
        }))
      }));
    }
    if (includeHighlights && !highlighted) {
      const retry = () => ({ ...snapshot, records: snapshot.records.map(({ timestamp, author, minute }) => ({ timestamp, author, minute })) });
      button('重新試讀', () => { cancelSelection?.(); void scan(scope, retry()); });
      button('手動指定亮點外框', () => { cancelSelection?.(); chooseOutline(scope, retry()); });
      if (unsupported && snapshot.records.some(record => record.highlights === undefined)) {
        button('繼續掃描其餘版本', () => { cancelSelection?.(); void scan(scope, snapshot, false); });
      }
    }
    button('送到 TeamFlow 核對', () => relay(snapshot));
    button('下載 JSON', () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'teamflow-canva-history.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    button('關閉', stop);
  }

  function relay(snapshot) {
    const url = new URL(destination);
    url.hash = new URLSearchParams({ canvaSync: snapshot.importId }).toString();
    const target = open(url.href, '_blank');
    if (!target) {
      status.textContent = '瀏覽器擋下了新視窗。請允許彈出視窗，或下載 JSON 到 TeamFlow 匯入。';
      return;
    }
    status.textContent = '等待 TeamFlow 接收，請保持兩個分頁開啟。';
    const message = { type: 'teamflow:canva-history', snapshot };
    const onReply = event => {
      if (event.source !== target || event.origin !== destination.origin ||
          event.data?.type !== 'teamflow:canva-history-received' || event.data.importId !== snapshot.importId) return;
      clearInterval(interval);
      window.removeEventListener('message', onReply);
      if (!closed) status.textContent = 'TeamFlow 已收到紀錄，請切到新分頁核對與儲存。';
    };
    const started = Date.now();
    const interval = setInterval(() => {
      if (closed || target.closed || Date.now() - started > 15_000) {
        clearInterval(interval);
        window.removeEventListener('message', onReply);
        if (!closed) status.textContent = 'TeamFlow 未接收。請先登入 TeamFlow，或下載 JSON 後手動匯入。';
        return;
      }
      target.postMessage(message, destination.origin);
    }, 250);
    window.addEventListener('message', onReply);
  }

  const scope = findScope();
  if (scope) void scan(scope);
  else {
    status.textContent = '請先打開 Canva「版本紀錄」。如果清單已開啟，可以手動選取一筆版本。';
    button('手動選擇清單', chooseSection);
    button('關閉', stop);
  }
}
