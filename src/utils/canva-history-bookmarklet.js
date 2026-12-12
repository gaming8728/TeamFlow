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
  const selectedVersion = '[aria-selected="true"],[aria-current="true"],[aria-current="version"],[aria-pressed="true"],[data-state="selected"]';
  const changeMarkers = '[data-change-highlight],[data-highlighted-change],[data-version-change],[aria-label],[title]';
  const changeLabel = /^(?:changed (?:object|element|text|image|page)|(?:added|removed|modified) (?:object|element|text|image|page)|change highlight|修改物件|修改的物件|已(?:新增|移除|刪除|修改)的?(?:物件|元素|文字|圖片|頁面)|變更亮點)(?:$|[:：，,\s])/i;
  const toggleLabel = /^(?:highlight changes|show changes|顯示變更(?:亮點)?|亮點變更|變更亮點|醒目提示變更|突出顯示變更)$/i;
  const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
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

  function highlightedObjects(scope) {
    const found = new Map();
    for (const node of document.querySelectorAll(changeMarkers)) {
      if (scope.contains(node) || panel.contains(node) || !visible(node) ||
          node.closest('button,a,[role="button"],[role="switch"],[role="menu"],[role="tooltip"]')) continue;
      const label = normalize(node.getAttribute('aria-label') || node.getAttribute('title'));
      const marker = ['data-change-highlight', 'data-highlighted-change', 'data-version-change']
        .some(attribute => node.hasAttribute(attribute) && node.getAttribute(attribute) !== 'false');
      if (!marker && !changeLabel.test(label)) continue;
      const pageNode = node.closest('[data-page-number],[data-slide-number],[aria-label*="page" i],[aria-label*="slide" i],[aria-label*="第"]');
      const pageText = pageNode?.getAttribute('aria-label') || '';
      const number = Number(pageNode?.getAttribute('data-page-number') || pageNode?.getAttribute('data-slide-number') ||
        pageText.match(/(?:頁|第|slide|page)\s*(\d+)/i)?.[1]);
      const page = Number.isInteger(number) && number >= 1 && number <= 1000 ? number : null;
      const explicit = normalize(node.getAttribute('data-object-label') || node.getAttribute('data-change-label'));
      const description = (explicit || label.replace(changeLabel, '').replace(/^[:：，,\s]+/, '') ||
        normalize(node.querySelector('title')?.textContent || (marker ? node.innerText : ''))).slice(0, 120);
      if (!description && page === null) continue;
      const item = { page, label: description };
      found.set(JSON.stringify(item), item);
      if (found.size >= 12) break;
    }
    return [...found.values()];
  }

  function enableHighlights(scope) {
    const toggles = [...document.querySelectorAll('[role="switch"],input[type="checkbox"],button[aria-pressed]')].filter(node =>
      visible(node) && !panel.contains(node) && toggleLabel.test(normalize(node.getAttribute('aria-label') ||
        [...(node.labels || [])].map(label => textOf(label)).join(' ') || textOf(node))));
    const local = toggles.filter(node => scope.contains(node));
    const toggle = local.length === 1 ? local[0] : toggles.length === 1 ? toggles[0] : null;
    if (!toggle) return;
    if (toggle.getAttribute('aria-checked') === 'false' || toggle.getAttribute('aria-pressed') === 'false' ||
        (toggle instanceof HTMLInputElement && !toggle.checked)) toggle.click();
  }

  async function readVersion(scope, row, record, interrupted, versionList) {
    const action = row.matches('button,[role="option"],[role="button"]') ? row
      : row.querySelector('button:has(time),[role="button"]:has(time),[role="option"]');
    if (!(action instanceof HTMLElement) || !action.isConnected || !scope.contains(action) ||
        action.matches('[disabled],[aria-disabled="true"],[aria-haspopup],button[type="submit"]') ||
        (action instanceof HTMLButtonElement && action.form && action.type === 'submit') ||
        /restore|恢復|還原|復原|make a copy|建立副本/i.test(action.getAttribute('aria-label') || action.getAttribute('title') || '')) return [];
    const wasSelected = row.matches(selectedVersion) || action.matches(selectedVersion);
    const original = JSON.stringify(highlightedObjects(versionList));
    action.click();
    let settled = '';
    for (let attempt = 0; attempt < 10 && !interrupted() && scope.isConnected; attempt++) {
      await delay(attempt ? 150 : 300);
      if (interrupted() || !scope.isConnected) break;
      const currentRow = collect(versionList).find(([, item]) => recordKey(item) === recordKey(record))?.[0];
      const selectedAction = currentRow?.querySelector('button:has(time),[role="button"]:has(time),[role="option"]');
      const confirmed = currentRow?.matches(selectedVersion) || selectedAction?.matches(selectedVersion);
      const items = highlightedObjects(versionList);
      const signature = JSON.stringify(items);
      if (confirmed && items.length && (wasSelected || signature !== original)) {
        if (signature === settled) return items;
        settled = signature;
      } else {
        settled = '';
      }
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

  async function scan(scope, prior = null) {
    const includeHighlights = Boolean(prior);
    actions.replaceChildren();
    let finish = false;
    button(includeHighlights ? '停止並保留目前結果' : '取消', includeHighlights ? () => { finish = true; } : stop);
    const scroller = scrollBox(scope);
    const original = scroller?.scrollTop;
    const records = new Map(prior?.records.map(record => [recordKey(record), record]));
    let highlighted = 0;
    const encoder = new TextEncoder();
    let payloadBytes = encoder.encode(JSON.stringify(prior?.records || [])).length;
    const versionList = scroller || scope;
    const interrupted = () => closed || finish;
    if (includeHighlights) enableHighlights(scope);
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
          const items = await readVersion(scope, row, saved, interrupted, versionList);
          const bytes = encoder.encode(JSON.stringify(items)).length + 14;
          if (!interrupted() && payloadBytes + bytes < 210 * 1024) {
            saved.highlights = items;
            payloadBytes += bytes;
            if (items.length) highlighted++;
          }
        }
      }
      if (!includeHighlights) status.textContent = `正在整理版本清單，已辨識 ${records.size} 筆…`;
    };
    let reachedEnd = !scroller;
    try {
      if (scroller) {
        scroller.scrollTo({ top: 0, behavior: 'instant' });
        await delay(120);
        let stable = 0;
        const started = performance.now();
        while (!interrupted() && scope.isConnected && (includeHighlights || records.size < 1000) &&
            performance.now() - started < (includeHighlights ? 600_000 : 45_000)) {
          await capture();
          if (interrupted() || !scope.isConnected) break;
          const oldHeight = scroller.scrollHeight;
          const atEnd = scroller.scrollTop + scroller.clientHeight >= oldHeight - 3;
          if (!atEnd) scroller.scrollTo({ top: scroller.scrollTop + Math.max(1, scroller.clientHeight * 0.7), behavior: 'instant' });
          await delay(atEnd ? 240 : 100);
          stable = atEnd && scroller.scrollHeight === oldHeight ? stable + 1 : 0;
          if (stable >= 3) {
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
      reachedEnd: Boolean(prior?.reachedEnd || reachedEnd), records: Array.from(records.values())
    };
    status.textContent = `讀到 ${records.size} 筆版本。${includeHighlights ? `其中 ${highlighted} 筆取得亮點，其餘尚無亮點證據。` : ''}${snapshot.reachedEnd ? '' : '清單尚未讀到末尾。'}傳送後可在 TeamFlow 核對並儲存。`;
    actions.replaceChildren();
    if (!includeHighlights) button('逐筆讀取變更亮點', () => void scan(scope, snapshot));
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
