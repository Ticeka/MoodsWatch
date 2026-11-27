export function splitAccentHeadline(text = '', accent = '') {
  const safeText = String(text || '');
  const safeAccent = String(accent || '');
  if (!safeAccent) {
    return { before: safeText, match: '', after: '' };
  }

  const index = safeText.indexOf(safeAccent);
  if (index === -1) {
    return { before: safeText, match: '', after: '' };
  }

  return {
    before: safeText.slice(0, index),
    match: safeAccent,
    after: safeText.slice(index + safeAccent.length),
  };
}
