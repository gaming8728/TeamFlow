export function canvaEditedPages({ changedPages, changedPreview }) {
  const pages = new Map(changedPages?.map(page => [page.page, page]));
  if (changedPreview?.hasHighlight && changedPreview.page !== null) {
    const { page, regions } = changedPreview;
    if (regions?.length || !pages.has(page)) pages.set(page, { page, regions });
  }
  return [...pages.values()].sort((a, b) => a.page - b.page);
}

export function canvaPageAttributions(records, memberIds) {
  const pages = new Map();
  const creators = new Map();
  const jointPages = new Set();
  // Imports follow Canva's newest-first history. Use the first creation from the oldest end.
  for (const { author, authors, timestamp, changedPreview, changedPages, mappedMemberId } of [...records].reverse()) {
    if (authors?.length || changedPages?.length || !changedPreview || changedPreview.page === null || changedPreview.hasHighlight ||
        timestamp === '目前版本' || creators.has(changedPreview.page)) continue;
    creators.set(changedPreview.page, { author, timestamp, memberId: mappedMemberId || memberIds.get(author) || null });
    pages.set(changedPreview.page, new Map());
  }
  for (const record of records) {
    const { author, authors, timestamp, mappedMemberId } = record;
    const editedPages = canvaEditedPages(record);
    if (authors?.length) {
      for (const { page } of editedPages) jointPages.add(page);
      continue;
    }
    const memberId = mappedMemberId || memberIds.get(author) || null;
    const key = memberId ? `member:${memberId}` : `author:${author}`;
    for (const { page, regions = [] } of editedPages) {
      let editors = pages.get(page);
      if (!editors) {
        editors = new Map();
        pages.set(page, editors);
      }
      let editor = editors.get(key);
      if (!editor) {
        editor = { memberId, author, timestamp, regions: new Map(), marked: false };
        editors.set(key, editor);
      }
      editor.marked ||= record.changedPages?.some(item => item.page === page) || false;
      for (const region of regions) {
        editor.regions.set(`${region.left},${region.top},${region.right},${region.bottom}`, region);
      }
    }
  }
  return [...pages].sort(([a], [b]) => a - b).map(([page, editors]) => {
    const list = [...editors.values()];
    const creator = creators.get(page);
    const sharedVersion = jointPages.has(page);
    const scope = sharedVersion || list.some(editor => !editor.memberId) || (creator && !creator.memberId) ? 'unconfirmed'
      : list.length > 1 || (creator && list.some(editor => editor.memberId !== creator.memberId)) ? 'shared' : 'single';
    return { page, scope, creator, sharedVersion, editors: list.map(editor => ({ ...editor, regions: [...editor.regions.values()] })) };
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
  return pages.map(({ page, scope, editors, creator, sharedVersion }) => {
    let hasBackground = false;
    const content = editors.flatMap(editor => {
      if (!byMember.get(editor.memberId)?.has(page) || decisions.get(editor.memberId) === 'page-edit') return [editor];
      hasBackground = true;
      const regions = editor.regions.filter(region => !coversSlide(region));
      return regions.length ? [{ ...editor, regions }] : [];
    });
    if (!hasBackground) return { page, scope, editors, creator, sharedVersion };
    const contentScope = sharedVersion || content.some(editor => !editor.memberId) || (creator && !creator.memberId) ? 'unconfirmed'
      : content.length > 1 || (creator && content.some(editor => editor.memberId !== creator.memberId)) ? 'shared' : 'content';
    return { page, scope: contentScope, editors: content, creator, sharedVersion };
  });
}
