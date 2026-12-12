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
