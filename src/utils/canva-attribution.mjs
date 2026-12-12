export function canvaPageAttributions(records, memberIds) {
  const pages = new Map();
  for (const { author, timestamp, changedPreview } of records) {
    if (!changedPreview?.hasHighlight || changedPreview.page === null) continue;
    const { page, regions = [] } = changedPreview;
    let editors = pages.get(page);
    if (!editors) {
      editors = new Map();
      pages.set(page, editors);
    }
    const memberId = memberIds.get(author) || null;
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
    const scope = list.some(editor => !editor.memberId) ? 'unconfirmed' : list.length === 1 ? 'single' : 'shared';
    return { page, scope, editors: list.map(editor => ({ ...editor, regions: [...editor.regions.values()] })) };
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
  return pages.map(({ page, scope, editors }) => {
    let hasBackground = false;
    const content = editors.flatMap(editor => {
      if (!byMember.get(editor.memberId)?.has(page) || decisions.get(editor.memberId) === 'page-edit') return [editor];
      hasBackground = true;
      const regions = editor.regions.filter(region => !coversSlide(region));
      return regions.length ? [{ ...editor, regions }] : [];
    });
    if (!hasBackground) return { page, scope, editors };
    const contentScope = content.some(editor => !editor.memberId) ? 'unconfirmed' : content.length > 1 ? 'shared' : 'content';
    return { page, scope: contentScope, editors: content };
  });
}
