#!/usr/bin/env node
// Rewrites literal pandoc cross-references ([@sec:label]) in the built HTML
// into in-book links to the matching section anchor, e.g.
//   [@sec:secMT_metrics] -> <a href="13-2_Parallel_Efficiency_Metrics_cn.html#sec:secMT_metrics">并行效率指标</a>
// The source Markdown keeps the pandoc syntax (used by the PDF build).
const fs = require('fs');
const path = require('path');

const bookDir = process.argv[2] || '_book';

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith('.html')) out.push(p);
  }
  return out;
}

function decode(s) {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const files = walk(bookDir);
const labels = new Map(); // "sec:label" -> { file, text }
const headingRe = /<h[1-6][^>]*\bid="(sec:[^"]+)"[^>]*>([\s\S]*?)<\/h[1-6]>/g;

for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  for (const m of html.matchAll(headingRe)) {
    const id = m[1];
    if (labels.has(id)) {
      console.warn(`duplicate section anchor ignored: ${id} (${file})`);
      continue;
    }
    labels.set(id, { file: path.resolve(file), text: decode(m[2]) });
  }
}

const unresolved = new Set();
let converted = 0;
let fixedAnchors = 0;

for (const file of files) {
  const abs = path.resolve(file);
  let html = fs.readFileSync(file, 'utf8');

  // Manually written links like [@sec:profiling](.../page.html#sec:profiling) keep
  // their href; only replace the ugly "@sec:profiling" link text.
  html = html.replace(
    /<a href="([^"]*#sec:([A-Za-z0-9_]+))"[^>]*>\[?@sec:\2\]?<\/a>/g,
    (m, href, label) => {
      const target = labels.get(`sec:${label}`);
      if (!target) {
        unresolved.add(`sec:${label}`);
        return m;
      }
      fixedAnchors++;
      return `<a href="${href}">${escapeHtml(target.text)}</a>`;
    }
  );

  // Plain literal references: [@sec:label]
  html = html.replace(/\[@sec:([A-Za-z0-9_]+)\]/g, (m, label) => {
    const target = labels.get(`sec:${label}`);
    if (!target) {
      unresolved.add(`sec:${label}`);
      return m;
    }
    let href;
    if (target.file === abs) {
      href = `#sec:${label}`;
    } else {
      const rel = path.relative(path.dirname(abs), target.file).split(path.sep).join('/');
      href = `${rel}#sec:${label}`;
    }
    converted++;
    return `<a href="${href}">${escapeHtml(target.text)}</a>`;
  });

  if (html !== fs.readFileSync(file, 'utf8')) fs.writeFileSync(file, html);
}

console.log(`cross-references: ${converted} section links, ${fixedAnchors} existing anchor texts fixed`);
if (unresolved.size) {
  console.warn(`unresolved section labels (left as-is): ${[...unresolved].sort().join(', ')}`);
}
