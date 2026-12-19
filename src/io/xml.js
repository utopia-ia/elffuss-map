// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// A small, non-validating XML reader for KML and GPX. It builds a tree of plain objects and never
// expands entities other than the five predefined ones and numeric references (no DOCTYPE entities,
// no external resources). Written here because DOMParser is a Trusted Types sink and is not in Node.

const PREDEF = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export class XmlError extends Error {}

function decode(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    }
    return PREDEF[e] ?? m;
  });
}

const localName = (n) => {
  const i = n.indexOf(':');
  return (i >= 0 ? n.slice(i + 1) : n).toLowerCase();
};

function parseAttrs(src) {
  const attrs = {};
  const re = /([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(src))) attrs[localName(m[1])] = decode(m[3] ?? m[4] ?? '');
  return attrs;
}

/**
 * Parses an XML document into { name, local, attrs, children, text } nodes. `text` is the
 * concatenated direct text (including CDATA) of the element.
 */
export function parseXml(input, { maxNodes = 2_000_000 } = {}) {
  const s = String(input).replace(/^\uFEFF/, '');
  const root = { name: '#document', local: '#document', attrs: {}, children: [], text: '' };
  const stack = [root];
  let i = 0;
  let nodes = 0;
  const n = s.length;
  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { stack[stack.length - 1].text += decode(s.slice(i)); break; }
    if (lt > i) stack[stack.length - 1].text += decode(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) {
      const e = s.indexOf('-->', lt + 4);
      if (e < 0) throw new XmlError('unclosed comment');
      i = e + 3; continue;
    }
    if (s.startsWith('<![CDATA[', lt)) {
      const e = s.indexOf(']]>', lt + 9);
      if (e < 0) throw new XmlError('unclosed CDATA');
      stack[stack.length - 1].text += s.slice(lt + 9, e);
      i = e + 3; continue;
    }
    if (s.startsWith('<?', lt)) {
      const e = s.indexOf('?>', lt + 2);
      if (e < 0) throw new XmlError('unclosed processing instruction');
      i = e + 2; continue;
    }
    if (s.startsWith('<!', lt)) {
      // DOCTYPE or similar: skipped, including an internal subset in brackets. Entities are never expanded.
      let depth = 0, j = lt + 2;
      for (; j < n; j++) {
        const c = s[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      i = j + 1; continue;
    }
    // A tag: find its end, skipping quoted attribute values.
    let j = lt + 1, q = '';
    for (; j < n; j++) {
      const c = s[j];
      if (q) { if (c === q) q = ''; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '>') break;
    }
    if (j >= n) throw new XmlError('unclosed tag');
    const body = s.slice(lt + 1, j);
    i = j + 1;
    if (body[0] === '/') {
      const name = body.slice(1).trim();
      // Close up to the matching open element (lenient with stray end tags).
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) { stack.length = k; break; }
      }
      continue;
    }
    const selfClose = body.endsWith('/');
    const inner = selfClose ? body.slice(0, -1) : body;
    const sp = inner.search(/\s/);
    const name = (sp < 0 ? inner : inner.slice(0, sp)).trim();
    if (!name) throw new XmlError('empty tag name');
    const node = { name, local: localName(name), attrs: sp < 0 ? {} : parseAttrs(inner.slice(sp)), children: [], text: '' };
    if (++nodes > maxNodes) throw new XmlError('too many elements');
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  const top = root.children.find((c) => c.local);
  if (!top) throw new XmlError('no root element');
  return top;
}

/** First direct child with this local name. */
export function child(node, local) {
  return node.children.find((c) => c.local === local) || null;
}

/** Direct children with this local name. */
export function children(node, local) {
  return node.children.filter((c) => c.local === local);
}

/** Text of the first direct child with this local name, trimmed ('' when absent). */
export function childText(node, local) {
  const c = child(node, local);
  return c ? c.text.trim() : '';
}

/** Every descendant with this local name, in document order. */
export function descendants(node, local, out = []) {
  for (const c of node.children) {
    if (c.local === local) out.push(c);
    descendants(c, local, out);
  }
  return out;
}

/** Escapes text for XML output. */
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}
