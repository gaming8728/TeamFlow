function syncCanvaHistory(importPage, isCanvaPreviewImageUrl) {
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

  const avatarSelector = 'img,[role="img"],[data-avatar],[data-testid*="avatar" i],[aria-label$="的頭像"],[aria-label$=" avatar" i]';
  const authorAction = /^(?:現在|版本紀錄|版本記錄|version history|命名版本|重新命名|選項|更多(?:選項|操作)?|還原(?:此版本)?|建立副本|more(?: options| actions)?|restore(?: this version)?|named version|rename(?: version)?|make a copy)$/i;

  function authorName(value) {
    const name = normalize(value).replace(/(?:的頭像|['’]s avatar)$/i, '').trim();
    return name.length >= 2 && name.length <= 160 && /\p{L}/u.test(name) &&
      !datePattern.test(name) && !currentLabel.test(name) && !authorAction.test(name) &&
      !/^(?:頭像|(?:(?:account|profile|member|user)\s+)?avatar|user|使用者|Canva)$/i.test(name) ? name : '';
  }

  function readAuthors(row, rawTimestamp) {
    const explicit = new Set([row, ...row.querySelectorAll('[data-author]')]
      .filter(visible).map(node => authorName(node.getAttribute('data-author'))).filter(Boolean));

    // Canva avatar graphics may be hidden from assistive technology while still drawn next to a name.
    const avatars = [...row.querySelectorAll(avatarSelector)].filter(node => node.getClientRects().length &&
      getComputedStyle(node).visibility !== 'hidden' && !node.closest('[inert]'));
    const names = new Set();
    for (const avatar of avatars) {
      for (let node = avatar; node && node !== row; node = node.parentElement) {
        let sibling = node.nextSibling;
        while (sibling?.nodeType === Node.TEXT_NODE && !normalize(sibling.textContent)) sibling = sibling.nextSibling;
        if (!sibling) continue;
        if (sibling instanceof Element && (!visible(sibling) || sibling.matches('[aria-haspopup],'+avatarSelector) ||
            sibling.querySelector(avatarSelector))) continue;
        const name = authorName(sibling.innerText || sibling.textContent);
        if (name) {
          names.add(name);
          break;
        }
      }
    }
    if (names.size >= explicit.size && names.size) return [...names];
    if (explicit.size) return [...explicit];

    const labels = new Set(textOf(row).replace(rawTimestamp, '').split(/[\n·]/)
      .map(authorName).filter(Boolean));
    const avatarNames = new Set(avatars.flatMap(avatar =>
      ['aria-label', 'alt', 'title'].map(attribute => authorName(avatar.getAttribute(attribute)))).filter(Boolean));
    const matchingLabels = [...avatarNames].filter(name => labels.has(name));
    if (labels.size === 1 || (labels.size > 1 && labels.size <= avatars.length)) return [...labels];
    if (matchingLabels.length) return matchingLabels;
    return !labels.size ? [...avatarNames] : [];
  }

  function readRowAuthors(row, scope, timestamp) {
    let authors = readAuthors(row, timestamp);
    // Some rows put the author list beside the dated button, inside a plain wrapper.
    for (let parent = row.parentElement, depth = 0; parent && parent !== scope && depth < 3; parent = parent.parentElement, depth++) {
      const text = textOf(parent);
      const dates = [...text.matchAll(new RegExp(datePattern.source, 'gi'))];
      const hasCurrent = /目前(?:的)?版本|現在的版本|current version/i.test(text);
      if (timestamp === '目前版本' ? dates.length : dates.length !== 1 || hasCurrent) break;
      const surrounding = readAuthors(parent, timestamp);
      if (surrounding.length > authors.length && authors.every(author => surrounding.includes(author))) authors = surrounding;
    }
    return authors.slice(0, 50);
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
      const authors = readRowAuthors(row, scope, current ? timestamp : rawTimestamp);
      candidates.set(row, { timestamp, author: authors.length === 1 ? authors[0] : '',
        ...(authors.length > 1 ? { authors } : {}),
        minute: current ? null : toMinute(timestamp, time?.getAttribute('datetime')) });
    }
    // Prefer the dated row over nested buttons used for each row's actions.
    return Array.from(candidates.entries()).filter(([row]) => {
      const outer = row.parentElement?.closest(rowSelector);
      return !outer || !candidates.has(outer);
    }).map(entry => ({ entry, top: entry[0].getBoundingClientRect().top }))
      .sort((a, b) => a.top - b.top).map(({ entry }) => entry);
  }

  const recordKey = record => JSON.stringify([record.timestamp, record.authors ? [...record.authors].sort() : record.author, record.minute]);
  const recordAuthors = record => record.authors || (record.author ? [record.author] : []);
  function authorsMatchOrIncomplete(first, second) {
    const a = recordAuthors(first);
    const b = recordAuthors(second);
    return a.every(name => b.includes(name)) || b.every(name => a.includes(name));
  }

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

  const thumbnailSelector = 'button[aria-labelledby],[role="tab"],button[aria-label],button[data-page-number],button[data-page-index],[role="button"][aria-labelledby],[role="button"][aria-label]';
  const editMarker = /(?:pencil|(?:edit|modified|changed)[-_ ]?(?:badge|marker|icon)|(?:slide|page) (?:edited|changed|modified)|(?:投影片|頁面).*(?:已編輯|有變更|已修改)|^(?:已編輯|有變更|已修改)$)/i;

  function diagonalPen(icon) {
    return [...icon.querySelectorAll('path,polyline,polygon,line')].some(path => {
      if (typeof path.getTotalLength !== 'function') return false;
      try {
        const length = path.getTotalLength();
        const first = path.getPointAtLength(0);
        let min = first.x - first.y;
        let max = min;
        let minAcross = first.x + first.y;
        let maxAcross = minAcross;
        for (let step = 1; step <= 12; step++) {
          const { x, y } = path.getPointAtLength(length * step / 12);
          min = Math.min(min, x - y);
          max = Math.max(max, x - y);
          minAcross = Math.min(minAcross, x + y);
          maxAcross = Math.max(maxAcross, x + y);
        }
        return length > 0 && max - min > Math.max(1, (maxAcross - minAcross) * 1.6);
      } catch {
        return false;
      }
    });
  }

  function markedThumbnails(root, versionList) {
    const pages = new Map();
    const mounted = new Map();
    const checkedStripParents = new Set();
    const cards = new Map();
    let strip;
    for (const thumbnail of root.querySelectorAll(thumbnailSelector)) {
      if (versionList.contains(thumbnail) || panel.contains(thumbnail) ||
          thumbnail.offsetWidth < 38 || thumbnail.offsetHeight < 20 || !visible(thumbnail)) continue;
      const page = pageNumber(thumbnail);
      if (!page) continue;
      mounted.set(page, thumbnail);
      if (!strip) {
        for (let parent = thumbnail.parentElement; parent && parent !== root; parent = parent.parentElement) {
          if (checkedStripParents.has(parent)) break;
          checkedStripParents.add(parent);
          if (parent.scrollWidth > parent.clientWidth + 3 && /auto|scroll|overlay/.test(getComputedStyle(parent).overflowX)) {
            strip = parent;
            break;
          }
        }
      }
      const thumb = thumbnail.getBoundingClientRect();
      const parent = thumbnail.parentElement;
      if (!cards.has(parent)) cards.set(parent, parent?.querySelectorAll(thumbnailSelector).length === 1);
      const card = cards.get(parent) ? parent : thumbnail;
      const hasMarker = [...card.querySelectorAll('svg,[data-icon],[data-testid],[aria-label],[title]')].some(node => {
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height || rect.width > 36 || rect.height > 36 ||
            rect.left < thumb.left - 12 || rect.left > thumb.left + thumb.width * 0.4 ||
            rect.top < thumb.top - 12 || rect.top > thumb.top + thumb.height * 0.45) return false;
        const symbol = node.querySelector('use');
        const labels = [node.getAttribute('aria-label'), node.getAttribute('data-icon'), node.getAttribute('data-testid'),
          node.getAttribute('title'), node.querySelector('title')?.textContent, symbol?.getAttribute('href'), symbol?.getAttribute('xlink:href')];
        if (labels.some(label => editMarker.test(label || ''))) return true;
        if (!node.matches('svg')) return false;
        for (let badge = node; badge && badge !== card; badge = badge.parentElement) {
          const bounds = badge.getBoundingClientRect();
          if (bounds.width > 36 || bounds.height > 36) break;
          const style = getComputedStyle(badge);
          const fill = color(style.backgroundColor);
          if (fill && (fill[3] ?? 1) >= 0.8 && Math.min(...fill.slice(0, 3)) >= 225 &&
              parseFloat(style.borderTopLeftRadius) >= 5) return diagonalPen(node);
        }
        const circle = node.querySelector('circle,ellipse');
        const fill = circle && color(getComputedStyle(circle).fill);
        return Boolean(fill && (fill[3] ?? 1) >= 0.8 && Math.min(...fill.slice(0, 3)) >= 225 && diagonalPen(node));
      });
      if (hasMarker) pages.set(page, { node: thumbnail, scrollLeft: strip?.scrollLeft });
    }
    const last = mounted.get(mounted.size);
    const allMounted = strip && last && [...mounted.keys()].every(page => page <= mounted.size) &&
      strip.scrollWidth - (last.getBoundingClientRect().right - strip.getBoundingClientRect().left + strip.scrollLeft) < last.offsetWidth;
    return { pages, strip, allMounted };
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

    function read() {
      const root = previewRoot.isConnected ? previewRoot : document;
      const overlay = (previousOverlay?.isConnected && findRegions(previousOverlay)) || findRegions(root);
      if (overlay) previousOverlay = overlay.parent;
      const active = activeSlide(root, versionList, overlay?.parent);
      const regions = overlay?.regions.slice(0, 12) || [];
      const regionKey = JSON.stringify(regions);
      return {
        page: active?.page ?? null, thumbnail: active?.node, boxes: overlay?.boxes || [],
        imageSource: active?.node === overlay?.parent ? undefined : active?.node,
        regions, regionKey
      };
    }

    function observe(onChange) {
      const observer = new MutationObserver(changes => {
        if (changes.some(({ target }) => !versionList.contains(target) && !panel.contains(target))) onChange();
      });
      observer.observe(previewRoot.isConnected ? previewRoot : document, {
        subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'style', 'aria-selected', 'aria-current', 'aria-pressed', 'aria-checked', 'aria-hidden',
          'aria-label', 'aria-labelledby', 'aria-posinset', 'tabindex', 'data-selected', 'data-state', 'data-page-number', 'data-slide-number',
          'data-page-index', 'data-slide-index', 'hidden', 'title', 'alt', 'src', 'srcset', 'href']
      });
      return observer;
    }

    return { read, observe, marked: () => markedThumbnails(previewRoot.isConnected ? previewRoot : document, versionList) };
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

  function thumbnailImageUrl(thumbnail) {
    if (!thumbnail) return;
    const { width, height } = thumbnail.getBoundingClientRect();
    if (width < 38 || height < 20) return;
    for (const node of [thumbnail, ...thumbnail.querySelectorAll('img,svg image,[style*="background"]')]) {
      const box = node.getBoundingClientRect();
      if (box.width < width * 0.7 || box.height < height * 0.7 || !visible(node)) continue;
      const background = getComputedStyle(node).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
      const src = node.localName === 'img' ? node.currentSrc || node.src :
        node.localName === 'image' ? node.getAttribute('href') || node.getAttribute('xlink:href') : background;
      if (isCanvaPreviewImageUrl(src)) return src;
    }
  }

  function readChangedPreview(scope, row, versionList, previewReader, interrupted, targetPage, captureImage = false) {
    const action = targetPage ? row : previewAction(scope, row);
    if (!action) return null;
    const before = previewReader.read();
    const alreadySelected = !targetPage && versionIsSelected(action, versionList);
    let start;
    let stable;
    function measure(now) {
      const current = previewReader.read();
      if (current.page === null || (targetPage && current.page !== targetPage)) return;
      const newSlide = current.page !== before.page || (current.thumbnail && current.thumbnail !== before.thumbnail);
      const newOverlay = current.boxes.some(node => !before.boxes.includes(node));
      const regionsChanged = current.regionKey !== before.regionKey;
      const selected = targetPage ? current.page === targetPage : versionIsSelected(action, versionList);
      if (!newSlide && !newOverlay && !regionsChanged &&
          !(selected && (alreadySelected || now - start >= 180))) return;
      // The new page label can arrive before the old page's overlay is removed.
      if (current.page !== before.page && current.boxes.length && !newOverlay && !regionsChanged &&
          (targetPage || now - start < 220)) return;
      if (stable?.page !== current.page || stable.regionKey !== current.regionKey) {
        stable = { page: current.page, regionKey: current.regionKey, at: now };
      }
      // A changed overlay on the selected version can settle in fewer frames. Empty previews
      // still wait for late overlays, since an empty result is used as page creation evidence.
      const freshHighlight = selected && (newOverlay || regionsChanged);
      const settleTime = current.regions.length ? (freshHighlight ? 20 : 32) : 90;
      // Direct timers can land before the next paint. Keep that frame as a buffer for empty results.
      const readyAt = Math.max(stable.at + settleTime, current.regions.length ? start : start + 136);
      if (now < readyAt) return readyAt;
      const imageUrl = selected && captureImage ? thumbnailImageUrl(current.imageSource) : undefined;
      if (selected && captureImage && !imageUrl && now < start + 320) return start + 320;
      return { page: current.page, hasHighlight: current.regions.length > 0, regions: current.regions,
        ...(imageUrl ? { imageUrl } : {}) };
    }

    return new Promise((resolve, reject) => {
      let frame;
      let timer;
      let deadline;
      const observer = previewReader.observe(scheduleFrame);

      function finish(result, error) {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        observer.disconnect();
        if (error) reject(error);
        else resolve(result);
      }

      function sample() {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        frame = undefined;
        const now = performance.now();
        if (interrupted() || !scope.isConnected || now >= deadline) return finish(null);
        try {
          const result = measure(now);
          if (typeof result === 'object') return finish(result);
          // A timer also catches computed-style changes that did not mutate an element.
          const next = Math.min(result ?? Infinity, now + 48, deadline);
          timer = setTimeout(sample, Math.ceil(next - now));
        } catch (error) {
          finish(null, error);
        }
      }

      function scheduleFrame() {
        if (frame === undefined) frame = requestAnimationFrame(sample);
      }

      try {
        action.click();
        start = performance.now();
        deadline = start + 850;
        scheduleFrame();
        timer = setTimeout(sample, 48);
      } catch (error) {
        finish(null, error);
      }
    });
  }

  async function readMarkedPreviews(scope, versionList, previewReader, preview, interrupted, joint, started) {
    let marked = previewReader.marked();
    if (joint || marked.pages.size) {
      const remaining = started + 136 - performance.now();
      if (remaining > 0) await delay(remaining);
      marked = previewReader.marked();
    }
    const strip = marked.strip;
    const original = strip?.scrollLeft;
    const results = new Map();
    const pending = new Map();

    async function readMounted(thumbnails) {
      for (const [page, entry] of [...thumbnails].sort(([a], [b]) => a - b)) {
        if (interrupted()) break;
        if (results.has(page)) continue;
        pending.set(page, entry);
        if (page === preview.page) {
          results.set(page, { page });
        } else if (entry.node.isConnected && pageNumber(entry.node) === page) {
          const result = await readChangedPreview(scope, entry.node, versionList, previewReader, interrupted, page);
          results.set(page, { page, ...(result?.regions.length ? { regions: result.regions } : {}) });
        }
      }
    }

    try {
      if (strip && !marked.allMounted) {
        const end = strip.scrollWidth - strip.clientWidth;
        const step = Math.max(1, Math.floor(strip.clientWidth * 0.8));
        for (let left = 0; !interrupted() && left <= end; left = Math.min(end, left + step)) {
          if (strip.scrollLeft !== left) {
            strip.scrollLeft = left;
            await nextFrame();
          }
          // Read mounted marked pages before the virtual strip recycles their controls.
          await readMounted(previewReader.marked().pages);
          if (left === end) break;
        }
      } else {
        await readMounted(marked.pages);
      }
      for (const [page, entry] of pending) {
        if (results.has(page)) continue;
        if (strip && entry.scrollLeft !== undefined && !interrupted()) {
          strip.scrollLeft = entry.scrollLeft;
          await nextFrame();
          const mounted = previewReader.marked().pages.get(page);
          if (mounted) await readMounted([[page, mounted]]);
        }
        if (!results.has(page)) results.set(page, { page });
      }
      return [...results.values()].sort((a, b) => a.page - b.page);
    } finally {
      if (strip) strip.scrollLeft = original;
    }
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

  const versionPositions = new WeakMap();

  async function scan(scope, prior = null) {
    if (!scope.isConnected) {
      scope = findScope();
      if (!scope) {
        status.textContent = '找不到 Canva 版本清單。請重新開啟「版本紀錄」後再繼續掃描。';
        return;
      }
    }
    const includeHighlights = Boolean(prior);
    actions.replaceChildren();
    let finish = false;
    button(includeHighlights ? '停止並保留目前結果' : '取消', includeHighlights ? () => { finish = true; } : stop);
    const scroller = scrollBox(scope);
    if (scroller && !prior) versionPositions.set(scroller, new Map());
    const positions = scroller && versionPositions.get(scroller);
    const original = scroller?.scrollTop;
    const records = new Map(prior?.records.map(record => [recordKey(record), record]));
    const positionsByTime = new Map();
    let checkedVersions = prior?.records.filter(record => record.changedPreview).length || 0;
    let changedVersions = prior?.records.filter(record => record.changedPreview?.hasHighlight || record.changedPages?.length).length || 0;
    const pending = prior?.records.filter(record => !record.changedPreview).reverse() || [];
    const timeCounts = new Map();
    for (const record of prior?.records || []) {
      timeCounts.set(record.timestamp, (timeCounts.get(record.timestamp) || 0) + 1);
    }
    let next = 0;
    const encoder = new TextEncoder();
    const imageBytes = url => url ? encoder.encode(JSON.stringify({ imageUrl: url })).length - 1 : 0;
    let previewImageBytes = (prior?.records || []).reduce((sum, record) => sum + imageBytes(record.changedPreview?.imageUrl), 0);
    let payloadBytes = encoder.encode(JSON.stringify(prior?.records || [])).length - previewImageBytes;
    const versionList = scroller || scope;
    const interrupted = () => closed || finish;
    const previewReader = includeHighlights ? createPreviewReader(scope, versionList) : null;
    function updateAuthors(saved, observed) {
      if (recordAuthors(observed).length <= recordAuthors(saved).length || !authorsMatchOrIncomplete(saved, observed)) return;
      const oldBytes = encoder.encode(JSON.stringify(saved)).length;
      const oldPosition = positions?.get(recordKey(saved));
      saved.author = observed.author;
      if (observed.authors) saved.authors = observed.authors;
      if (oldPosition !== undefined) positions.set(recordKey(saved), oldPosition);
      payloadBytes += encoder.encode(JSON.stringify(saved)).length - oldBytes;
    }
    const capture = async () => {
      const rows = collect(versionList);
      if (!includeHighlights) {
        const scrollTop = scroller?.scrollTop ?? 0;
        const listTop = versionList.getBoundingClientRect().top;
        for (const [row, record] of rows) {
          const key = recordKey(record);
          const time = JSON.stringify([record.timestamp, record.minute]);
          const top = row.getBoundingClientRect().top - listTop + scrollTop;
          const slots = positionsByTime.get(time) || [];
          const seen = slots.find(item => Math.abs(item.top - top) <= 3 && authorsMatchOrIncomplete(item.record, record));
          if (seen) {
            updateAuthors(seen.record, record);
            continue;
          }
          if (records.has(key)) continue;
          const bytes = encoder.encode(JSON.stringify(record)).length + 1;
          if (records.size >= 1000 || payloadBytes + bytes >= 210 * 1024) break;
          records.set(key, record);
          positions?.set(key, scrollTop);
          slots.push({ top, record });
          positionsByTime.set(time, slots);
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
      observer.observe(versionList, { childList: true, characterData: true, subtree: true, attributes: true,
        attributeFilter: ['aria-label', 'alt', 'title', 'data-author'] });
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
            const liveRecord = sameTime[0]?.[1];
            if (sameTime.length === 1 && saved.minute === liveRecord.minute && authorsMatchOrIncomplete(saved, liveRecord)) entry = sameTime[0];
          }
          const [row, liveRecord] = entry || [];
          if (!row?.isConnected) break;
          updateAuthors(saved, liveRecord);
          next++;
          status.textContent = `正在讀取 ${saved.timestamp} 的差異頁。已確認 ${checkedVersions} / ${records.size} 筆版本。`;
          const started = performance.now();
          let preview = await readChangedPreview(scope, row, versionList, previewReader, interrupted, undefined,
            !saved.author && !saved.authors?.length);
          const action = previewAction(scope, row);
          if (!preview && (!action || !versionIsSelected(action, versionList) || interrupted())) continue;
          if (listChanged && timeCounts.get(saved.timestamp) === 1) {
            mountedRows = collect(versionList);
            byKey = new Map(mountedRows.map(entry => [recordKey(entry[1]), entry]));
            listChanged = false;
            const matches = mountedRows.filter(([, record]) => record.timestamp === saved.timestamp && record.minute === saved.minute);
            if (matches.length === 1) updateAuthors(saved, matches[0][1]);
          }
          const changedPages = await readMarkedPreviews(scope, versionList, previewReader, preview || {}, interrupted, Boolean(saved.authors), started);
          if (!preview && !changedPages.length) continue;
          preview ||= { page: null, hasHighlight: false, regions: [] };
          let photoBytes = imageBytes(preview.imageUrl);
          if (previewImageBytes + photoBytes > 24 * 1024) {
            delete preview.imageUrl;
            photoBytes = 0;
          }
          const bytes = encoder.encode(JSON.stringify(preview)).length + 19 +
            (changedPages.length ? encoder.encode(JSON.stringify(changedPages)).length + 16 : 0) - photoBytes;
          if (payloadBytes + bytes >= 210 * 1024) {
            finish = true;
            break;
          }
          saved.changedPreview = preview;
          if (changedPages.length) saved.changedPages = changedPages;
          payloadBytes += bytes;
          previewImageBytes += photoBytes;
          checkedVersions++;
          if (preview.hasHighlight || changedPages.length) changedVersions++;
        }
      } finally {
        observer.disconnect();
      }
    };
    let reachedEnd = !scroller;
    try {
      if (includeHighlights) {
        status.textContent = '正在從 Canva 網頁讀取筆形標記與亮點。';
        enableHighlights(scope);
        await nextFrame();
        await nextFrame();
      }
      if (scroller) {
        const expected = pending.length ? recordKey(pending[0]) : null;
        const anchor = expected && positions?.get(expected);
        const fallback = includeHighlights ? scroller.scrollHeight : 0;
        scroller.scrollTo({ top: anchor ?? fallback, behavior: 'instant' });
        await nextFrame();
        if (anchor != null && !collect(versionList).some(([, record]) => recordKey(record) === expected)) {
          scroller.scrollTo({ top: fallback, behavior: 'instant' });
          await nextFrame();
        }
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
      version: 1, collectorRevision: 3, importId: crypto.randomUUID(), designId: design[1],
      reachedEnd: prior ? prior.reachedEnd : reachedEnd, records: Array.from(records.values())
    };
    status.textContent = `讀到 ${records.size} 筆版本。${snapshot.reachedEnd ? '' : '清單尚未讀到末尾。'}`;
    if (includeHighlights) {
      status.textContent += `已確認 ${checkedVersions} 筆版本，${changedVersions} 筆讀到亮點或筆形標記。`;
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
