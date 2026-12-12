function syncCanvaHistory(importPage) {
  const design = /^\/design\/([\w-]{6,80})\//.exec(location.pathname);
  if (!['https://www.canva.com', 'https://canva.com'].includes(location.origin) || !design) {
    alert('請在 Canva 開啟設計與「版本紀錄」，再點擊書籤。');
    return;
  }
  if (document.getElementById('teamflow-canva-sync')) return;
  const destination = new URL(importPage);
  const datePattern = /(?:\d{4}[-/.年]\s*\d{1,2}[-/.月]\s*\d{1,2}日?|\d{1,2}月\s*\d{1,2}日|今天|昨天|today|yesterday|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2})[^\n]{0,22}?(?:(?:上午|下午)\s*)?\d{1,2}:\d{2}(?:\s*[AP]M)?/i;
  const rowSelector = '[role="option"],[role="listitem"],[role="row"],li,button,[role="button"]';
  const currentLabel = /^(目前(?:的)?版本|現在的版本|Current version)$/i;
  const selectedVersion = '[aria-selected="true"],[aria-current]:not([aria-current="false"]),[aria-pressed="true"],[data-selected="true"],[data-state="selected"],[data-state="active"]';
  const toggleLabel = /^(?:highlight changes|show changes|(?:影片|投影片)?亮點變更|顯示變更(?:亮點)?|變更亮點|修改物件亮點|醒目提示變更|突出顯示變更)$/i;
  const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
  const nextFrame = () => new Promise(resolve => {
    const finish = () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      resolve();
    };
    const frame = requestAnimationFrame(finish);
    const timeout = setTimeout(finish, 32);
  });
  const normalize = value => (value || '').replace(/[\u200b\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const visible = element => Boolean(element?.getClientRects().length)
    && getComputedStyle(element).visibility !== 'hidden' && !element.closest('[aria-hidden="true"],[inert]');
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

  const avatarSelector = 'img,[role="img"],[data-testid*="avatar" i],[aria-label$="的頭像"],[aria-label$=" avatar" i]';
  const authorAction = /^(?:現在|版本紀錄|版本記錄|version history|命名版本|重新命名|更多(?:選項|操作)?|還原(?:此版本)?|建立副本|more(?: options)?|restore(?: this version)?|named version|rename(?: version)?|make a copy)$/i;

  function authorName(value) {
    const name = normalize(value).replace(/(?:的頭像|['’]s avatar)$/i, '').trim();
    return name.length >= 2 && name.length <= 160 && /\p{L}/u.test(name) &&
      !datePattern.test(name) && !currentLabel.test(name) && !authorAction.test(name) &&
      !/^(?:頭像|avatar|user|使用者|Canva)$/i.test(name) ? name : '';
  }

  function readAuthor(row, rawTimestamp) {
    const explicit = new Set([row, ...row.querySelectorAll('[data-author]')]
      .filter(visible).map(node => authorName(node.getAttribute('data-author'))).filter(Boolean));
    if (explicit.size) return explicit.size === 1 ? [...explicit][0] : '';

    const avatars = [...row.querySelectorAll(avatarSelector)].filter(visible);
    const names = new Set();
    for (const avatar of avatars) {
      for (let node = avatar; node && node !== row; node = node.parentElement) {
        const sibling = node.nextElementSibling;
        if (!sibling || !visible(sibling) || sibling.matches('button,[role="button"],[aria-haspopup]') ||
            sibling.matches(avatarSelector) || sibling.querySelector(avatarSelector)) continue;
        const name = authorName(sibling.innerText || sibling.textContent);
        if (name) {
          names.add(name);
          break;
        }
      }
    }
    if (names.size) return names.size === 1 ? [...names][0] : '';

    const labels = new Set(textOf(row).replace(rawTimestamp, '').split(/[\n·]/)
      .map(authorName).filter(Boolean));
    if (labels.size === 1) return [...labels][0];
    const avatarNames = new Set(avatars.flatMap(avatar =>
      ['aria-label', 'alt', 'title'].map(attribute => authorName(avatar.getAttribute(attribute)))).filter(Boolean));
    const matchingLabels = [...avatarNames].filter(name => labels.has(name));
    if (matchingLabels.length === 1) return matchingLabels[0];
    return !labels.size && avatarNames.size === 1 ? [...avatarNames][0] : '';
  }

  function collect(scope) {
    const candidates = new Map();
    for (const row of scope.querySelectorAll(rowSelector)) {
      if (!visible(row) || row.closest('#teamflow-canva-sync')) continue;
      const time = row.querySelector('time,[datetime]');
      const rowText = textOf(row);
      if (new Set([...rowText.matchAll(new RegExp(datePattern.source, 'gi'))].map(match => normalize(match[0]))).size > 1) continue;
      const currentHeading = [...row.children].find(child => currentLabel.test(normalize(child.textContent)));
      const current = Boolean(currentHeading) || currentLabel.test(normalize(rowText.split('\n')[0])) ||
        currentLabel.test(normalize(row.getAttribute('aria-label')));
      const timestamp = current ? '目前版本' : normalize(textOf(time || row).match(datePattern)?.[0] || rowText.match(datePattern)?.[0]);
      if (!timestamp || timestamp.length > 120) continue;
      const rawTimestamp = current ? currentHeading?.textContent || rowText.split('\n')[0] : rowText.match(datePattern)?.[0] || timestamp;
      candidates.set(row, { timestamp, author: readAuthor(row, rawTimestamp),
        minute: current ? null : toMinute(timestamp, time?.getAttribute('datetime')) });
    }
    // Prefer the dated row over nested buttons used for each row's actions.
    return Array.from(candidates.entries()).filter(([row]) => {
      const outer = row.parentElement?.closest(rowSelector);
      return !outer || !candidates.has(outer);
    }).map(entry => ({ entry, top: entry[0].getBoundingClientRect().top }))
      .sort((a, b) => a.top - b.top).map(({ entry }) => entry);
  }

  const recordKey = record => JSON.stringify([record.timestamp, record.author, record.minute]);

  const pageSelector = '[data-page-number],[data-slide-number],[data-page-index],[data-slide-index],[aria-posinset],[aria-label],[aria-labelledby],[title],[alt]';
  const pageInLabel = /^(?:第\s*(\d+)\s*[頁页張张]|(?:投影片|頁面|slide|page)\s*#?\s*(\d+))(?:$|\s+(?:of|共)\s*\d+)/i;

  function linkedLabel(node) {
    return normalize(node.getAttribute('aria-labelledby')?.split(/\s+/)
      .map(id => document.getElementById(id)?.textContent || '').join(' '));
  }

  function pageNumber(node) {
    for (let pageNode = node.closest(pageSelector); pageNode; pageNode = pageNode.parentElement?.closest(pageSelector)) {
      const direct = pageNode.getAttribute('data-page-number') || pageNode.getAttribute('data-slide-number') ||
        pageNode.getAttribute('aria-posinset') ||
        (linkedLabel(pageNode) || pageNode.getAttribute('aria-label') || pageNode.getAttribute('title') || pageNode.getAttribute('alt'))
          ?.match(pageInLabel)?.slice(1).find(Boolean);
      const index = pageNode.getAttribute('data-page-index') ?? pageNode.getAttribute('data-slide-index');
      const number = direct ? Number(direct) : index !== null && /^\d+$/.test(index) ? Number(index) + 1 : 0;
      if (Number.isInteger(number) && number >= 1 && number <= 1000) return number;
    }
    return null;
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
      : [...row.querySelectorAll('button,[role="button"],[role="option"]')].find(control => {
        const text = control.getAttribute('aria-label') || textOf(control);
        return datePattern.test(text) || currentLabel.test(normalize(text.split('\n')[0]));
      });
    if (!(action instanceof HTMLElement) || !action.isConnected || !scope.contains(action) ||
        action.matches('[disabled],[aria-disabled="true"],[aria-haspopup],button[type="submit"]') ||
        (action instanceof HTMLButtonElement && action.form && action.type === 'submit') ||
        /restore|恢復|還原|復原|make a copy|建立副本/i.test(action.getAttribute('aria-label') || action.getAttribute('title') || '')) return null;
    return action;
  }

  function color(value) {
    const parts = value.match(/[\d.]+/g)?.map(Number);
    return value.startsWith('rgb') && parts?.length >= 3 ? parts : null;
  }

  function violet(values) {
    return values && values[0] > values[1] + 9 && values[2] > values[0] + 9;
  }

  function activeSlide(root, versionList, slide) {
    const selectors = `button[aria-labelledby][tabindex="0"],[role="tab"][aria-labelledby][tabindex="0"],${selectedVersion}`;
    const labelled = [];
    for (const node of root.querySelectorAll(selectors)) {
      if (versionList.contains(node) || panel.contains(node) || !visible(node)) continue;
      const linked = pageInLabel.test(linkedLabel(node));
      if (!linked && !node.matches(selectedVersion)) continue;
      const page = pageNumber(node);
      if (!page) continue;
      const style = getComputedStyle(node);
      const border = color(style.borderTopColor);
      const outlined = linked && style.borderTopStyle === 'solid' && parseFloat(style.borderTopWidth) > 0 &&
        violet(border) && (border[3] ?? 1) >= 0.65;
      labelled.push({ page, node, linked, outlined, selected: node.matches(selectedVersion) });
    }
    // Canva gives every thumbnail tabindex="0". Its active thumbnail alone has the violet outline.
    const outlined = labelled.filter(item => item.outlined);
    const explicit = labelled.filter(item => item.selected);
    const linked = labelled.filter(item => item.linked);
    const matches = outlined.length ? outlined : explicit.length ? explicit : linked;
    if (matches.length && matches.every(item => item.page === matches[0].page)) return matches[0];
    if (matches.length) return null;
    const page = slide && pageNumber(slide);
    return page ? { page, node: slide } : null;
  }

  function createPreviewReader(scope, versionList) {
    let previousOverlay;
    let previewRoot = document;
    for (let node = scope; node && node !== document.body; node = node.parentElement) {
      if (node.querySelector('#page-navigator-description')) {
        previewRoot = node;
        break;
      }
    }
    const boxSelector = 'div[style*="top:"][style*="left:"][style*="width:"][style*="height:"]';

    function findRegions(root) {
      const overlays = new Map();
      for (const node of root.querySelectorAll(boxSelector)) {
        if (!node.style.top || !node.style.left || !node.style.width || !node.style.height ||
            versionList.contains(node) || panel.contains(node) || !visible(node)) continue;
        const parent = node.parentElement;
        const box = parent?.getBoundingClientRect();
        if (!box || box.width < 260 || box.height < 135 || box.width * box.height < 55_000) continue;
        const style = getComputedStyle(node);
        if (style.position !== 'absolute' || style.borderTopStyle !== 'solid' || parseFloat(style.borderTopWidth) < 1) continue;
        const border = color(style.borderTopColor);
        const fill = color(style.backgroundColor);
        // Canva draws a translucent fill and a solid outline in the same violet.
        if (!violet(border) || !fill || !(fill[3] > 0.1 && fill[3] < 0.95) ||
            border.slice(0, 3).some((value, index) => Math.abs(value - fill[index]) > 5)) continue;
        const regionBox = node.getBoundingClientRect();
        const left = Math.max(0, Math.floor((regionBox.left - box.left) * 100 / box.width));
        const top = Math.max(0, Math.floor((regionBox.top - box.top) * 100 / box.height));
        const right = Math.min(100, Math.ceil((regionBox.right - box.left) * 100 / box.width));
        const bottom = Math.min(100, Math.ceil((regionBox.bottom - box.top) * 100 / box.height));
        if (left >= right || top >= bottom) continue;
        const overlay = overlays.get(parent) || { parent, area: box.width * box.height, regions: [], boxes: [] };
        overlay.regions.push({ left, top, right, bottom });
        overlay.boxes.push(node);
        overlays.set(parent, overlay);
      }
      return [...overlays.values()].sort((a, b) => b.area - a.area)[0];
    }

    return () => {
      const root = previewRoot.isConnected ? previewRoot : document;
      const overlay = (previousOverlay?.isConnected && findRegions(previousOverlay)) || findRegions(root);
      if (overlay) previousOverlay = overlay.parent;
      const active = activeSlide(root, versionList, overlay?.parent);
      const regions = overlay?.regions.slice(0, 12) || [];
      const regionKey = JSON.stringify(regions);
      return {
        page: active?.page ?? null, thumbnail: active?.node, boxes: overlay?.boxes || [],
        regions, regionKey
      };
    };
  }

  function versionIsSelected(action, list) {
    for (let node = action, depth = 0; node && node !== list && depth < 4; node = node.parentElement, depth++) {
      if (node.matches(selectedVersion) || node.getAttribute('aria-checked') === 'true') return true;
      const background = color(getComputedStyle(node).backgroundColor);
      if (background && background[0] >= 205 && background[1] >= 175 &&
          background[0] > background[1] + 2 && background[2] > background[0] + 5) return true;
    }
    return false;
  }

  async function readChangedPreview(scope, row, versionList, readPreview, interrupted) {
    const action = previewAction(scope, row);
    if (!action) return null;
    const before = readPreview();
    const alreadySelected = versionIsSelected(action, versionList);
    const start = performance.now();
    action.click();
    let stable;
    while (!interrupted() && scope.isConnected && performance.now() - start < 850) {
      await nextFrame();
      const now = performance.now();
      if (interrupted()) break;
      const current = readPreview();
      if (current.page === null) continue;
      const newSlide = current.page !== before.page || (current.thumbnail && current.thumbnail !== before.thumbnail);
      const newOverlay = current.boxes.some(node => !before.boxes.includes(node));
      const regionsChanged = current.regionKey !== before.regionKey;
      const selected = versionIsSelected(action, versionList);
      if (!newSlide && !newOverlay && !regionsChanged &&
          !(selected && (alreadySelected || now - start >= 180))) continue;
      // The new page label can arrive before the old page's overlay is removed.
      if (current.page !== before.page && current.boxes.length && !newOverlay && !regionsChanged && now - start < 220) continue;
      if (stable?.page !== current.page || stable.regionKey !== current.regionKey) {
        stable = { page: current.page, regionKey: current.regionKey, at: now };
      }
      // A changed overlay on the selected version can settle in fewer frames. Empty previews
      // still wait for late overlays, since an empty result is used as page creation evidence.
      if (!current.regions.length && now - start < 120) continue;
      const freshHighlight = selected && (newOverlay || regionsChanged);
      const settleTime = current.regions.length ? (freshHighlight ? 20 : 32) : 90;
      if (now - stable.at >= settleTime) {
        return { page: current.page, hasHighlight: current.regions.length > 0, regions: current.regions };
      }
    }
    return null;
  }

  function findScope() {
    const headings = document.querySelectorAll('h1,h2,h3,h4,p,span,div:not(:has(*)),[role="heading"],[role="dialog"][aria-label],aside[aria-label],[aria-label="版本紀錄"],[aria-label="Version history" i]');
    for (const heading of headings) {
      if (!/^(版本紀錄|版本記錄|版本歷史|版本历史|版本记录|version history)$/i.test(
        normalize(heading.getAttribute('aria-label') || heading.textContent)) || !visible(heading)) continue;
      for (let node = heading.parentElement, depth = 0; node && node !== document.body && depth < 7; node = node.parentElement, depth++) {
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

  async function scan(scope, prior = null) {
    const includeHighlights = Boolean(prior);
    actions.replaceChildren();
    let finish = false;
    button(includeHighlights ? '停止並保留目前結果' : '取消', includeHighlights ? () => { finish = true; } : stop);
    const scroller = scrollBox(scope);
    const original = scroller?.scrollTop;
    const records = new Map(prior?.records.map(record => [recordKey(record), record]));
    let checkedVersions = prior?.records.filter(record => record.changedPreview).length || 0;
    let changedVersions = prior?.records.filter(record => record.changedPreview?.hasHighlight).length || 0;
    const pending = prior?.records.filter(record => !record.changedPreview).reverse() || [];
    const timeCounts = new Map();
    for (const record of prior?.records || []) {
      timeCounts.set(record.timestamp, (timeCounts.get(record.timestamp) || 0) + 1);
    }
    let next = 0;
    const encoder = new TextEncoder();
    let payloadBytes = encoder.encode(JSON.stringify(prior?.records || [])).length;
    const versionList = scroller || scope;
    const interrupted = () => closed || finish;
    const readPreview = includeHighlights ? createPreviewReader(scope, versionList) : null;
    const capture = async () => {
      const rows = collect(versionList);
      if (!includeHighlights) {
        for (const [, record] of rows) {
          const key = recordKey(record);
          if (records.has(key)) continue;
          const bytes = encoder.encode(JSON.stringify(record)).length + 1;
          if (records.size >= 1000 || payloadBytes + bytes >= 210 * 1024) break;
          records.set(key, record);
          payloadBytes += bytes;
        }
        status.textContent = `正在整理版本清單，已辨識 ${records.size} 筆…`;
        return;
      }

      // Clicking can redraw the same list. Never advance past an older row that is not mounted yet.
      let mountedRows = rows;
      let byKey = new Map(rows.map(entry => [recordKey(entry[1]), entry]));
      let listChanged = false;
      const observer = new MutationObserver(() => { listChanged = true; });
      observer.observe(versionList, { childList: true, characterData: true, subtree: true });
      try {
        while (next < pending.length && !interrupted()) {
          if (listChanged) {
            mountedRows = collect(versionList);
            byKey = new Map(mountedRows.map(entry => [recordKey(entry[1]), entry]));
            listChanged = false;
          }
          const saved = pending[next];
          let entry = byKey.get(recordKey(saved));
          if (!entry && timeCounts.get(saved.timestamp) === 1) {
            const sameTime = mountedRows.filter(([, record]) => record.timestamp === saved.timestamp);
            if (sameTime.length === 1 && (!saved.author || !sameTime[0][1].author)) entry = sameTime[0];
          }
          const [row, liveRecord] = entry || [];
          if (!row?.isConnected) break;
          if (!saved.author && liveRecord.author) {
            saved.author = liveRecord.author;
            payloadBytes += encoder.encode(JSON.stringify(liveRecord.author)).length - 2;
          }
          next++;
          status.textContent = `正在讀取 ${saved.timestamp} 的差異頁。已確認 ${checkedVersions} / ${records.size} 筆版本。`;
          const preview = await readChangedPreview(scope, row, versionList, readPreview, interrupted);
          if (!preview) continue;
          const bytes = encoder.encode(JSON.stringify(preview)).length + 19;
          if (payloadBytes + bytes >= 210 * 1024) {
            finish = true;
            break;
          }
          saved.changedPreview = preview;
          payloadBytes += bytes;
          checkedVersions++;
          if (preview.hasHighlight) changedVersions++;
        }
      } finally {
        observer.disconnect();
      }
    };
    let reachedEnd = !scroller;
    try {
      if (includeHighlights) {
        status.textContent = '正在從 Canva 網頁讀取差異頁與亮點。';
        enableHighlights(scope);
        await nextFrame();
        await nextFrame();
      }
      if (scroller) {
        scroller.scrollTo({ top: includeHighlights ? scroller.scrollHeight : 0, behavior: 'instant' });
        await nextFrame();
        let stable = 0;
        const started = performance.now();
        while (!interrupted() && scope.isConnected && (includeHighlights || records.size < 1000) &&
            performance.now() - started < (includeHighlights ? 600_000 : 45_000)) {
          const top = scroller.scrollTop;
          await capture();
          if (interrupted() || !scope.isConnected || (includeHighlights && next === pending.length)) break;
          const oldHeight = scroller.scrollHeight;
          const atEnd = includeHighlights ? top <= 3 : top + scroller.clientHeight >= oldHeight - 3;
          const step = Math.max(1, scroller.clientHeight * 0.7) * (includeHighlights ? -1 : 1);
          scroller.scrollTo({ top: atEnd ? top : top + step, behavior: 'instant' });
          if (atEnd) await delay(150);
          else await nextFrame();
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
      reachedEnd: prior ? prior.reachedEnd : reachedEnd, records: Array.from(records.values())
    };
    status.textContent = `讀到 ${records.size} 筆版本。${snapshot.reachedEnd ? '' : '清單尚未讀到末尾。'}`;
    if (includeHighlights) {
      status.textContent += `已確認 ${checkedVersions} 筆差異頁，${changedVersions} 筆讀到 Canva 亮點。`;
      if (checkedVersions < records.size) status.textContent += `有 ${records.size - checkedVersions} 筆預覽未確認，可繼續掃描。`;
    }
    actions.replaceChildren();
    if (snapshot.records.some(record => !record.changedPreview)) {
      button(checkedVersions ? '繼續掃描差異頁' : '掃描差異頁', () => void scan(scope, snapshot));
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
