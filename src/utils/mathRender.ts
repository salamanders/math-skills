import katex from 'katex';

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely renders prose mixed with display `$$...$$` and inline `$...$` LaTeX using KaTeX.
 * Non-math prose segments are strictly HTML-escaped. Numeric currency like `\$80` is preserved.
 */
export function renderMathText(input: string): string {
  if (!input) return '';

  // Protect escaped literal dollar signs `\$` via placeholder token
  const DOLLAR_TOKEN = '\u0000DOLLAR\u0000';
  const normalized = input.replace(/\\\$/g, DOLLAR_TOKEN);

  // Tokenize $$...$$ display math or $...$ inline math
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let result = '';
  let lastIndex = 0;

  for (const match of normalized.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const textChunk = normalized.slice(lastIndex, idx).replaceAll(DOLLAR_TOKEN, '$');
      result += escapeHtml(textChunk);
    }

    const displayTex = match[1];
    const inlineTex = match[2];
    const isDisplay = displayTex !== undefined;
    const tex = (isDisplay ? displayTex : inlineTex).replaceAll(DOLLAR_TOKEN, '\\$');

    try {
      result += katex.renderToString(tex, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: false,
      });
    } catch {
      result += `<code>${escapeHtml(tex)}</code>`;
    }

    lastIndex = idx + match[0].length;
  }

  if (lastIndex < normalized.length) {
    const tail = normalized.slice(lastIndex).replaceAll(DOLLAR_TOKEN, '$');
    result += escapeHtml(tail);
  }

  return result;
}
