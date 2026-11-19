/**
 * Client-Side Allow-List DOM Sanitizer
 * Mirrors backend allow-list specification for question, option, and solution HTML rendering.
 */

const ALLOWED_TAGS = new Set([
  'p', 'span', 'div', 'b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'br',
  'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'img',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote',
]);

const ALLOWED_ATTRS = new Set([
  'class', 'style', 'colspan', 'rowspan', 'align', 'valign',
  'width', 'height', 'border', 'src', 'alt', 'title',
]);

export function sanitizeHtml(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Remove dangerous executable nodes
  const dangerous = doc.querySelectorAll('script, iframe, style, link, meta, object, embed');
  dangerous.forEach((node) => node.remove());

  // Recursively sanitize all elements
  function cleanElement(node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tagName = node.tagName.toLowerCase();

      // If tag is not allowed, replace with its child nodes (unwrap)
      if (!ALLOWED_TAGS.has(tagName)) {
        const parent = node.parentNode;
        if (parent) {
          while (node.firstChild) {
            parent.insertBefore(node.firstChild, node);
          }
          parent.removeChild(node);
        }
        return;
      }

      // Sanitize attributes
      const attrs = Array.from(node.attributes);
      for (const attr of attrs) {
        const attrName = attr.name.toLowerCase();

        // Strip event handlers (onclick, onload, etc.)
        if (attrName.startsWith('on')) {
          node.removeAttribute(attr.name);
          continue;
        }

        // Only keep allowed attributes
        if (!ALLOWED_ATTRS.has(attrName)) {
          node.removeAttribute(attr.name);
          continue;
        }

        // Clean style attribute
        if (attrName === 'style') {
          const styleVal = attr.value;
          if (/url\(|expression\(|behavior\(|javascript:/i.test(styleVal)) {
            node.removeAttribute(attr.name);
          }
        }

        // Clean src attribute on img
        if (attrName === 'src') {
          const srcVal = attr.value.trim();
          if (!/^(https?:\/\/|\/api\/media\/|data:image\/(png|jpeg|gif|webp))/i.test(srcVal)) {
            node.removeAttribute(attr.name);
          }
        }
      }
    }

    // Clean child nodes
    Array.from(node.childNodes).forEach(cleanElement);
  }

  Array.from(doc.body.childNodes).forEach(cleanElement);

  return doc.body.innerHTML;
}
