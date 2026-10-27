/** Raise Markdown ATX headings by one level without touching fenced code. */
export function demoteHeadings(text) {
  const lines = String(text ?? '').split('\n');
  let fence = null;
  return lines.map((line) => {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker !== null) {
      const token = marker[1][0];
      if (fence === null) fence = token;
      else if (fence === token) fence = null;
      return line;
    }
    if (fence !== null) return line;
    return line.replace(/^(\s*)(#+)(\s)/, (_match, indent, hashes, space) => `${indent}#${hashes}${space}`);
  }).join('\n');
}
