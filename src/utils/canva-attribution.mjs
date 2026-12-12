export function canvaPageAttributions(records, memberIds) {
  const pages = new Map();
  const creators = new Map();
  // Imports follow Canva's newest-first history. Use the first creation from the oldest end.
  for (const { author, timestamp, changedPreview, mappedMemberId } of [...records].reverse()) {
    if (!changedPreview || changedPreview.page === null || changedPreview.hasHighlight ||
        timestamp === '目前版本' || creators.has(changedPreview.page)) continue;
    creators.set(changedPreview.page, { author, timestamp, memberId: mappedMemberId || memberIds.get(author) || null });
    pages.set(changedPreview.page, new Map());
  }
  for (const { author, timestamp, changedPreview, mappedMemberId } of records) {
    if (!changedPreview?.hasHighlight || changedPreview.page === null) continue;
    const { page, regions = [] } = changedPreview;
    let editors = pages.get(page);
    if (!editors) {
      editors = new Map();
      pages.set(page, editors);
    }
    const memberId = mappedMemberId || memberIds.get(author) || null;
    const key = memberId ? `member:${memberId}` : `author:${author}`;
    let editor = editors.get(key);
    if (!editor) {
      editor = { memberId, author, timestamp, regions: new Map() };
      editors.set(key, editor);
    }
    for (const region of regions) {
      editor.regions.set(`${region.left},${region.top},${region.right},${region.bottom}`, region);
    }
  }
  return [...pages].sort(([a], [b]) => a - b).map(([page, editors]) => {
    const list = [...editors.values()];
    const creator = creators.get(page);
    const scope = list.some(editor => !editor.memberId) || (creator && !creator.memberId) ? 'unconfirmed'
      : list.length > 1 || (creator && list.some(editor => editor.memberId !== creator.memberId)) ? 'shared' : 'single';
    return { page, scope, creator, editors: list.map(editor => ({ ...editor, regions: [...editor.regions.values()] })) };
  });
}

function coversSlide(region) {
  return region.left <= 10 && region.top <= 10 && region.right >= 90 && region.bottom >= 90;
}

export function canvaBackgroundCandidates(pages) {
  const candidates = new Map();
  for (const { page, editors } of pages) {
    for (const { memberId, timestamp, regions } of editors) {
      if (!memberId || !regions.some(coversSlide)) continue;
      const candidate = candidates.get(memberId) || { memberId, timestamp, pages: [] };
      candidate.pages.push(page);
      candidates.set(memberId, candidate);
    }
  }
  return [...candidates.values()].filter(candidate => candidate.pages.length >= 2);
}

export function canvaContentAttributions(pages, candidates, decisions) {
  const byMember = new Map(candidates.map(candidate => [candidate.memberId, new Set(candidate.pages)]));
  return pages.map(({ page, scope, editors, creator }) => {
    let hasBackground = false;
    const content = editors.flatMap(editor => {
      if (!byMember.get(editor.memberId)?.has(page) || decisions.get(editor.memberId) === 'page-edit') return [editor];
      hasBackground = true;
      const regions = editor.regions.filter(region => !coversSlide(region));
      return regions.length ? [{ ...editor, regions }] : [];
    });
    if (!hasBackground) return { page, scope, editors, creator };
    const contentScope = content.some(editor => !editor.memberId) || (creator && !creator.memberId) ? 'unconfirmed'
      : content.length > 1 || (creator && content.some(editor => editor.memberId !== creator.memberId)) ? 'shared' : 'content';
    return { page, scope: contentScope, editors: content, creator };
  });
}
