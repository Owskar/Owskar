// Draws the images on my GitHub profile. The workflow in .github/workflows runs it every day.
//
//   node .github/cards/build.mjs dist              live data, needs GITHUB_TOKEN
//   node .github/cards/build.mjs dist data.json    saved data, for trying out a change
//
// The wording is in config.json. Each image is drawn twice, for GitHub's light and dark themes.
// Text is drawn as outlines (glyphs.json), so it looks the same in every browser.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const config = read('config.json');
const icons = read('icons.json');
const fonts = read('glyphs.json'); // r regular, s semibold, d display
const [outDir = 'dist', saved] = process.argv.slice(2);

// ---------------------------------------------------------------- themes

const THEMES = {
  light: {
    card: '#ffffff', soft: '#f6f8fa', line: '#d1d9e0', ink: '#1f2328', dim: '#59636e', track: '#e6eaef',
    accent: '#0969da', solid: '#0969da', onSolid: '#ffffff',
    blue: ['#ddf4ff', '#0969da'], purple: ['#fbefff', '#8250df'], green: ['#dafbe1', '#1a7f37'], orange: ['#fff1e5', '#bc4c00'],
    cells: ['#eef6ff', '#d3e9ff', '#a5d3ff', '#6cb4fb', '#2f86e8'],
    scene: { sky: ['#f7fbff', '#deeeff'], disc: '#cfe5ff', tile: '#ffffff', edge: '#d1d9e0', shade: '#1b4f8f', case: '#2b333d', screen: ['#ffffff', '#eef6ff'], base: '#c3ccd6', notch: '#a3afbc', leaf: ['#2da44e', '#4ac26b'], pot: '#e08a52', mug: '#ffffff' },
  },
  dark: {
    card: '#151b23', soft: '#212830', line: '#3d444d', ink: '#f0f6fc', dim: '#9198a1', track: '#2a313c',
    accent: '#4493f8', solid: '#1f6feb', onSolid: '#ffffff',
    blue: ['#1a2f4d', '#58a6ff'], purple: ['#2f2650', '#b392f9'], green: ['#17352a', '#3fb950'], orange: ['#3a2519', '#f0883e'],
    cells: ['#182231', '#1a2f4d', '#1c4378', '#1f5fb8', '#388bfd'],
    scene: { sky: ['#151b23', '#13263f'], disc: '#18345a', tile: '#212830', edge: '#3d444d', shade: '#000000', case: '#0b0f14', screen: ['#1b2430', '#121a26'], base: '#59636e', notch: '#3d444d', leaf: ['#238636', '#2ea043'], pot: '#b5652f', mug: '#d1d9e0' },
  },
};

// Follows the reader's device instead. Used for the images shown on phones.
const flat = (theme) => Object.entries(theme).filter(([k]) => k !== 'scene').flatMap(([k, v]) => (Array.isArray(v) ? v.map((c, i) => [`${k}${i}`, c]) : [[k, v]]));
const vars = (theme) => `svg{${flat(theme).map(([k, v]) => `--${k}:${v}`).join(';')}}`;
const AUTO = {
  ...Object.fromEntries(Object.entries(THEMES.light).map(([k, v]) => [k, Array.isArray(v) ? v.map((_, i) => `var(--${k}${i})`) : `var(--${k})`])),
  css: `${vars(THEMES.light)}@media (prefers-color-scheme:dark){${vars(THEMES.dark)}}`,
};

// ---------------------------------------------------------------- data

async function load() {
  if (saved) return JSON.parse(readFileSync(saved, 'utf8')).data;
  const { login, featured } = config;
  const query = `query ($login: String!, $repo: String!, $merged: String!, $open: String!, $elsewhere: String!, $starter: String!) {
    user(login: $login) {
      contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } }
      repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
        nodes { languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } } }
      }
    }
    repository(owner: $login, name: $repo) { latestRelease { tagName } }
    merged: search(query: $merged, type: ISSUE) { issueCount }
    open: search(query: $open, type: ISSUE) { issueCount }
    elsewhere: search(query: $elsewhere, type: ISSUE, first: 10) {
      nodes { ... on PullRequest { title number state repository { nameWithOwner } } }
    }
    starter: search(query: $starter, type: ISSUE, first: 3) { issueCount nodes { ... on Issue { title number } } }
  }`;
  const mine = `author:${login} is:pr is:public`;
  const variables = {
    login,
    repo: featured.repo,
    merged: `${mine} is:merged`,
    open: `${mine} is:open`,
    elsewhere: `${mine} -user:${login} sort:created-desc`,
    starter: `repo:${login}/${featured.repo} is:issue is:open label:"good first issue" sort:created-desc`,
  };
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'user-agent': `${login}-profile-cards` },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub answered ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
  return body.data;
}

// ---------------------------------------------------------------- text

const drawable = (text, font) =>
  [...String(text).normalize('NFC')]
    .flatMap((c) => (fonts[font].g[c] ? c : [...c.normalize('NFKD')].filter((d) => fonts[font].g[d])))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

// Glyph positions in thousandths of the font size, and the total width in pixels
function layout(text, font, size, track = 0) {
  const { g, k } = fonts[font];
  const chars = [...drawable(text, font)];
  let pen = 0;
  const placed = chars.map((c, i) => {
    const at = pen;
    pen += g[c][0] + (k[c + chars[i + 1]] ?? 0) + track * 1000;
    return [c, Math.round(at)];
  });
  return { placed, width: (pen * size) / 1000 };
}
const widthOf = (...args) => layout(...args).width;

function wrap(text, font, size, width, maxLines) {
  const lines = [''];
  for (const word of drawable(text, font).split(' ')) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (!lines.at(-1) || widthOf(longer, font, size) <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  if (lines.length <= maxLines && lines.every((l) => widthOf(l, font, size) <= width)) return lines;
  let last = lines.slice(maxLines - 1).join(' ');
  while (widthOf(`${last}…`, font, size) > width) last = last.slice(0, -1).trimEnd();
  return [...lines.slice(0, maxLines - 1), `${last}…`];
}

// ---------------------------------------------------------------- drawing

const n = (v) => +v.toFixed(2);
const escape = (s) => s.replace(/[\x00-\x1f]/g, ' ').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const RIGHT = 10, BELOW = 8; // clear space beside and under each image, which makes the gaps in the README

class Image {
  constructor(T, w, h, label, { frame = true, right = RIGHT } = {}) {
    Object.assign(this, { T, w, h, label, frame, right, body: '', defs: '', css: T.css ?? '', glyphs: new Map() });
  }
  add(svg) { this.body += svg; return this; }

  text(value, x, y, { font = 'r', size = 14, fill = this.T.ink, anchor = 'start', track = 0 } = {}) {
    const { placed, width } = layout(value, font, size, track);
    const uses = placed.map(([c, at]) => {
      const outline = fonts[font].g[c][1];
      if (!outline) return '';
      const key = font + c;
      if (!this.glyphs.has(key)) this.glyphs.set(key, [`g${this.glyphs.size.toString(36)}`, outline]);
      return `<use href="#${this.glyphs.get(key)[0]}" x="${at}"/>`;
    });
    const left = x - { start: 0, middle: width / 2, end: width }[anchor];
    return this.add(`<g transform="translate(${n(left)} ${n(y)}) scale(${size / 1000})" fill="${fill}">${uses.join('')}</g>`);
  }
  icon(name, x, y, size, stroke, weight = 2) {
    return this.add(`<g transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" fill="none" stroke="${stroke}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</g>`);
  }
  box(x, y, w, h, r, fill, stroke) {
    const e = stroke ? 0.5 : 0; // keeps one-pixel lines sharp
    return this.add(`<rect x="${n(x + e)}" y="${n(y + e)}" width="${n(w - 2 * e)}" height="${n(h - 2 * e)}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''}/>`);
  }
  rule(x, y, w) { return this.add(`<path d="M${x} ${y + 0.5}h${w}" stroke="${this.T.line}"/>`); }
  dot(x, y, r, fill) { return this.add(`<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${fill}"/>`); }

  // a small label with a tinted background; returns its left edge
  badge(value, right, middle, [back, front]) {
    const w = widthOf(value, 's', 12) + 16;
    this.box(right - w, middle - 11, w, 22, 11, back).text(value, right - w / 2, middle + 4.3, { font: 's', size: 12, fill: front, anchor: 'middle' });
    return right - w;
  }
  tile(name, x, y, size, [back, front]) {
    const inner = size * 0.54;
    return this.box(x, y, size, size, size * 0.22, back).icon(name, x + (size - inner) / 2, y + (size - inner) / 2, inner, front);
  }
  toString() {
    const { T, w, h, right } = this;
    const frame = this.frame ? `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="8" fill="${T.card}" stroke="${T.line}"/>` : '';
    const glyphs = [...this.glyphs.values()].map(([id, d]) => `<path id="${id}" d="${d}"/>`).join('');
    const W = w + right, H = h + BELOW;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${escape(this.label)}">` +
      `<defs>${this.defs}${glyphs}</defs>${this.css && `<style>${this.css}</style>`}${frame}${this.body}</svg>\n`;
  }
}

// Sizes: a row of two is 402 + 402 wide, a row of three is 263 x 3, and both line up with the 818 banner
const FULL = 818, HALF = 402, THIRD = 263;
const CODE = { JavaScript: '#f1e05a', Python: '#3572A5' };

// ---------------------------------------------------------------- top of the page

function banner(T, phone) {
  const { name, role, place, line } = config;
  const [w, h] = phone ? [HALF, 232] : [FULL, 208];
  const img = new Image(T, w, h, `${name}, ${role}, ${place}. ${line}.`, { right: 0 });
  // a field of squares, like a contribution graph, that gets denser towards the edge
  const step = phone ? 21 : 25, size = step - 6, margin = 7, from = phone ? 0 : 0.54;
  const noise = (x, y) => (Math.sin(x * 1.27 + y * 0.83) + Math.sin(x * 0.61 - y * 1.71 + 2) + Math.sin(x * 2.3 + y * 2.9 + 5)) / 6 + 0.5;
  const cols = Math.floor((w * (1 - from)) / step), rows = phone ? 4 : 8;
  let cells = '';
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < rows; r++) {
      const x = w - margin - size - c * step, y = margin + r * step;
      const near = 1 - c / cols; // 1 at the right edge
      const level = Math.min(4, Math.floor(noise(c, r) * (0.45 + near * 0.95) * 4.4));
      const opacity = Math.min(1, near * 1.7) * (phone ? 1 - r * 0.2 : 1);
      cells += `<rect x="${n(x)}" y="${n(y)}" width="${size}" height="${size}" rx="4" fill="${T.cells[level]}" opacity="${n(opacity)}"/>`;
    }
  img.add(cells);
  const left = phone ? 24 : 36, top = phone ? 132 : 86;
  img.text(name, left - 2, top, { font: 'd', size: phone ? 33 : 44, track: -0.022 });
  img.text(role, left, top + (phone ? 30 : 36), { font: 's', size: phone ? 17 : 19, fill: T.accent });
  const after = left + widthOf(role, 's', phone ? 17 : 19) + 14;
  img.icon('map-pin', after, top + (phone ? 16 : 21), phone ? 16 : 17, T.dim).text(place, after + 22, top + (phone ? 30 : 36), { size: phone ? 15 : 16, fill: T.dim });
  const size2 = phone ? 15 : 16.5, room = phone ? w - 48 : w * 0.56;
  wrap(line, 'r', size2, room, 2).forEach((l, i) => img.text(l, left, top + (phone ? 59 : 72) + i * 21, { size: size2, fill: T.dim }));
  return img;
}

function link(T, { label, icon, main }) {
  const w = Math.round(widthOf(label, 's', 14)) + 48;
  const img = new Image(T, w, 34, label, { frame: false, right: 4 });
  const ink = main ? T.onSolid : T.ink;
  return img.box(0, 0, w, 34, 6, main ? T.solid : T.soft, main ? undefined : T.line)
    .icon(icon, 13, 9, 16, main ? T.onSolid : T.dim)
    .text(label, 35, 22.1, { font: 's', size: 14, fill: ink });
}

// ---------------------------------------------------------------- open source

function meta(img, x, y, { language, note }) {
  if (language) {
    img.dot(x + 6, y - 4.6, 6, CODE[language]).text(language, x + 18, y, { size: 13, fill: img.T.dim });
    x += 18 + widthOf(language, 'r', 13) + 16;
  }
  return note ? img.text(note, x, y, { size: 13, fill: img.T.dim }) : img;
}

function featured(T, release) {
  const { repo, icon, tint, kind, text, facts, call, ...rest } = config.featured;
  const img = new Image(T, HALF, 304, `${repo}: ${text}`);
  img.tile(icon, 24, 24, 48, T[tint]);
  img.text(repo, 86, 45, { font: 's', size: 20, track: -0.012 }).text(kind, 86, 66, { size: 13.5, fill: T.dim });
  if (release) img.badge(release, HALF - 24, 38, T.green);
  wrap(text, 'r', 15, HALF - 48, 2).forEach((l, i) => img.text(l, 24, 104 + i * 22, { size: 15 }));
  facts.forEach((fact, i) => img.icon('check', 24, 148 + i * 27, 16, T.green[1], 2.4).text(fact, 49, 161 + i * 27, { size: 14, fill: T.dim }));
  img.rule(1, 252, HALF - 2);
  meta(img, 24, 283, rest);
  const end = HALF - 24;
  return img.text(call, end - 22, 283, { font: 's', size: 13, fill: T.accent, anchor: 'end' }).icon('arrow-right', end - 16, 270.5, 16, T.accent);
}

// A laptop that listens, with the things it takes care of floating around it
function illustration(T) {
  const S = T.scene, mid = HALF / 2;
  const img = new Image(T, HALF, 304, 'Illustration: a laptop listening to a voice, with email, files, reminders and a calendar around it');
  const fade = (id, [a, b]) => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  img.defs += fade('sky', S.sky) + fade('screen', S.screen) +
    `<linearGradient id="voice" gradientUnits="userSpaceOnUse" x1="133" x2="269"><stop stop-color="${T.accent}"/><stop offset="1" stop-color="${T.purple[1]}"/></linearGradient>` +
    `<filter id="soft" x="-40%" y="-40%" width="180%" height="190%"><feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="${S.shade}" flood-opacity=".18"/></filter>`;
  const shape = (d, fill, more = '') => img.add(`<path d="${d}" fill="${fill}"${more && ' ' + more}/>`);
  const line = (d, stroke, width, more = '') => img.add(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"${more && ' ' + more}/>`);

  // backdrop: sky, sound rings and a few squares from the banner
  img.add(`<rect x="1" y="1" width="${HALF - 2}" height="302" rx="7.5" fill="url(#sky)"/>`);
  [168, 138].forEach((r, i) => img.add(`<circle cx="${mid}" cy="160" r="${r}" fill="none" stroke="${T.accent}" stroke-opacity="${0.12 + i * 0.07}" stroke-width="1.5" clip-path="url(#inside)"/>`));
  img.defs += `<clipPath id="inside"><rect x="1" y="1" width="${HALF - 2}" height="255" rx="7.5"/></clipPath>`;
  img.add(`<circle cx="${mid}" cy="160" r="108" fill="${S.disc}" fill-opacity=".75"/>`);
  [[22, 24, 12, 3], [40, 24, 12, 2], [22, 42, 12, 2], [350, 270, 12, 2], [368, 270, 12, 3], [112, 26, 9, 2], [282, 30, 9, 3]].forEach(([x, y, s, c]) => img.add(`<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="3" fill="${T.cells[c]}"/>`));

  // desk
  img.add('<g transform="translate(0 9)">');
  line('M34 248H370', S.base, 3);

  // plant
  img.add('<g transform="translate(-13 0)">');
  shape('M76 218C62 212 54 198 55 182C70 186 78 200 76 218Z', S.leaf[1]);
  shape('M76 218C72 200 76 182 88 170C96 186 92 206 76 218Z', S.leaf[0]);
  shape('M76 219C80 208 92 199 106 199C104 212 92 220 76 219Z', S.leaf[1]);
  shape('M59 217H95L91 243Q90 247 86 247H68Q64 247 63 243Z', S.pot);
  shape('M56 213H98Q100 213 100 215V220Q100 222 98 222H56Q54 222 54 220V215Q54 213 56 213Z', S.pot);
  shape('M59 222H95L94.500 225H59.500Z', '#000000', 'fill-opacity=".14"').add('</g>');

  // mug
  img.add('<g transform="translate(8 0)">');
  line('M351 224H355Q361 224 361 230Q361 236 355 236H350', S.edge, 6);
  line('M351 224H355Q361 224 361 230Q361 236 355 236H350', S.mug, 4);
  line('M326 206Q322 201 326 196T326 186M338 206Q334 201 338 196T338 186', T.dim, 2, 'stroke-opacity=".45"');
  shape('M314 214H351V238Q351 247 342 247H323Q314 247 314 238Z', S.mug, `stroke="${S.edge}"`);
  shape('M314.500 222H350.500V228H314.500Z', T.accent, 'fill-opacity=".85"').add('</g>');

  // laptop
  img.add(`<g filter="url(#soft)"><rect x="104" y="96" width="194" height="138" rx="11" fill="${S.case}"/></g>`);
  img.add(`<rect x="104.500" y="96.500" width="193" height="137" rx="10.500" fill="none" stroke="${S.edge}" stroke-opacity=".5"/>`);
  img.add(`<rect x="112" y="104" width="178" height="122" rx="4" fill="url(#screen)"/>`);
  [122, 131, 140].forEach((x) => img.dot(x, 114, 2.6, S.edge));
  [10, 18, 30, 20, 36, 50, 34, 58, 44, 58, 34, 50, 36, 20, 30, 18, 10].forEach((h, i) => img.add(`<rect x="${135 + i * 8}" y="${158 - h / 2}" width="4" height="${h}" rx="2" fill="url(#voice)"/>`));
  img.dot(mid, 206, 12, T.solid).icon('mic', mid - 7.5, 198.5, 15, T.onSolid, 2.2);
  line('M150 206H174M228 206H252', S.edge, 4);
  shape('M94 234H308L316 243Q318 249 312 249H90Q84 249 86 243Z', S.base);
  line('M96 235H306', '#ffffff', 1, 'stroke-opacity=".45"');
  shape('M178 234H224L221 238.500Q220 240 218 240H184Q182 240 181 238.500Z', S.notch);

  // what it takes care of
  const tile = (name, x, y, turn, tint) => {
    img.add(`<g transform="rotate(${turn} ${x + 25} ${y + 25})"><rect x="${x}" y="${y}" width="50" height="50" rx="13" fill="${S.tile}" stroke="${S.edge}" stroke-opacity=".7" filter="url(#soft)"/>`);
    return img.icon(name, x + 13, y + 13, 24, tint, 1.9).add('</g>');
  };
  line('M88 96Q96 104 106 112M78 150Q91 152 102 156M314 92Q306 102 297 110M322 154Q310 156 300 158', T.accent, 2.4, 'stroke-dasharray=".1 7" stroke-opacity=".75"');
  tile('mail', 42, 52, -7, T.blue[1]);
  tile('folder', 24, 120, 6, T.orange[1]);
  tile('bell', 308, 46, 7, T.purple[1]);
  tile('calendar-check', 326, 122, -6, T.green[1]);

  // the voice
  img.add(`<g filter="url(#soft)"><rect x="${mid - 46}" y="40" width="92" height="36" rx="18" fill="${T.solid}"/><path d="M${mid - 7} 75h14l-7 8z" fill="${T.solid}"/></g>`);
  [8, 14, 20, 12, 18, 24, 16, 20, 10, 14, 8].forEach((h, i) => img.add(`<rect x="${mid - 31.5 + i * 6}" y="${58 - h / 2}" width="3" height="${h}" rx="1.500" fill="${T.onSolid}"/>`));
  return img.add(`</g><rect x=".5" y=".5" width="${HALF - 1}" height="303" rx="8" fill="none" stroke="${T.line}"/>`);
}

function project(T, { title, icon, tint, kind, text, ...rest }, phone) {
  const [w, h, pad] = phone ? [HALF, 192, 24] : [THIRD, 208, 20];
  const img = new Image(T, w, h, `${title}: ${text}`);
  img.tile(icon, pad, pad, 40, T[tint]);
  img.text(title, pad + 52, pad + 17, { font: 's', size: 16 }).text(kind, pad + 52, pad + 35, { size: 13, fill: T.dim });
  wrap(text, 'r', 14, w - 2 * pad, phone ? 2 : 3).forEach((l, i) => img.text(l, pad, pad + 69 + i * 20.5, { size: 14, fill: T.dim }));
  img.rule(1, h - 48, w - 2);
  meta(img, pad, h - 20, rest);
  return img.icon('arrow-right', w - pad - 16, h - 32.5, 16, T.dim);
}

// ---------------------------------------------------------------- on GitHub

const PANEL = 260;

function panel(T, icon, title, label) {
  const img = new Image(T, HALF, PANEL, label);
  return img.icon(icon, 24, 21, 17, T.dim).text(title, 50, 35, { font: 's', size: 16 });
}

function languages(T, { totalCount, nodes }) {
  const size = {}, color = {};
  for (const { languages: { edges } } of nodes)
    for (const { size: bytes, node } of edges) { size[node.name] = (size[node.name] ?? 0) + bytes; color[node.name] = node.color; }
  const total = Object.values(size).reduce((a, b) => a + b, 0) || 1;
  const top = Object.entries(size).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, bytes]) => ({ name, share: (bytes / total) * 100 }));
  const img = panel(T, 'code-xml', 'Languages', `Languages in my public repositories: ${top.map((l) => `${l.name} ${l.share.toFixed(1)}%`).join(', ')}`);
  img.text(`Across ${totalCount} repositories`, HALF - 24, 35, { size: 13, fill: T.dim, anchor: 'end' });
  const w = HALF - 48;
  img.defs += `<clipPath id="bar"><rect x="24" y="62" width="${w}" height="10" rx="5"/></clipPath>`;
  let x = 24, bar = `<rect x="24" y="62" width="${w}" height="10" fill="${T.track}"/>`;
  for (const { name, share } of top) {
    const part = (share / 100) * w;
    bar += `<rect x="${n(x)}" y="62" width="${n(Math.max(1, part - 2))}" height="10" fill="${color[name] ?? T.dim}"/>`;
    x += part;
  }
  img.add(`<g clip-path="url(#bar)">${bar}</g>`);
  top.forEach(({ name, share }, i) => {
    const left = 24 + (i % 2) * 188, y = 111 + Math.floor(i / 2) * 36;
    img.dot(left + 6, y - 4.8, 6, color[name] ?? T.dim).text(name === 'Jupyter Notebook' ? 'Jupyter' : name, left + 20, y, { font: 's', size: 14 });
    img.text(`${share.toFixed(1)}%`, left + 166, y, { size: 13.5, fill: T.dim, anchor: 'end' });
  });
  return img;
}

function contributions(T, { totalContributions, weeks }) {
  const months = new Map();
  for (const { date, contributionCount } of weeks.flatMap((w) => w.contributionDays))
    months.set(date.slice(0, 7), (months.get(date.slice(0, 7)) ?? 0) + contributionCount);
  const last = [...months].slice(-12), peak = Math.max(1, ...last.map(([, c]) => c));
  const total = totalContributions.toLocaleString('en');
  const img = panel(T, 'chart-column', `${total} contributions`, `${total} contributions in the last 12 months`);
  img.text('Last 12 months', HALF - 24, 35, { size: 13, fill: T.dim, anchor: 'end' });
  const step = (HALF - 48) / 12, bar = 18, floor = 214, tall = 118;
  img.rule(24, floor, HALF - 48);
  last.forEach(([month, count], i) => {
    const x = 24 + i * step + (step - bar) / 2, mid = x + bar / 2;
    const h = count ? Math.max(3, (count / peak) * tall) : 0, r = Math.min(3, h);
    if (h) img.add(`<path d="M${n(x)} ${floor}v${n(r - h)}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}v${n(h - r)}z" fill="${T.accent}"/>`);
    img.text(count, mid, floor - h - 7, { font: count === peak ? 's' : 'r', size: 12, fill: count === peak ? T.ink : T.dim, anchor: 'middle' });
    img.text(new Date(`${month}-01T00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' }), mid, floor + 21, { size: 12, fill: T.dim, anchor: 'middle' });
  });
  return img;
}

// Three rows, each with an icon, a title and where it lives. A title too long for one line
// takes the second as well, and the number moves behind it.
function rows(img, list) {
  const { T } = img;
  const room = HALF - 50 - 16;
  list.slice(0, 3).forEach(({ icon, tint, title, repo, number }, i) => {
    const y = 56 + i * 67, tag = `#${number}`, tail = widthOf(tag, 'r', 13) + 7;
    img.rule(1, y, HALF - 2).icon(icon, 24, y + 17.5, 17, tint);
    if (repo || widthOf(title, 's', 14) <= room) {
      img.text(wrap(title, 's', 14, room, 1)[0], 50, y + 30.5, { font: 's', size: 14 });
      img.text(wrap(`${repo ?? config.featured.repo} ${tag}`, 'r', 13, room, 1)[0], 50, y + 50.5, { size: 13, fill: T.dim });
      return;
    }
    const [first, rest] = wrap(title, 's', 14, room, 2);
    const second = wrap(rest, 's', 14, room - tail, 1)[0];
    img.text(first, 50, y + 30.5, { font: 's', size: 14 }).text(second, 50, y + 50.5, { font: 's', size: 14 });
    img.text(tag, 50 + widthOf(second, 's', 14) + 7, y + 50.5, { size: 13, fill: T.dim });
  });
  return img;
}

function pullRequests(T, merged, open, elsewhere) {
  const list = elsewhere.filter((pr) => pr.state !== 'CLOSED').map((pr) => ({
    icon: pr.state === 'MERGED' ? 'git-merge' : 'git-pull-request',
    tint: pr.state === 'MERGED' ? T.purple[1] : T.green[1],
    title: drawable(pr.title, 's') || `Pull request #${pr.number}`,
    repo: pr.repository.nameWithOwner,
    number: pr.number,
  }));
  const img = panel(T, 'git-pull-request', 'Pull requests', `${merged} pull requests merged and ${open} open. In other projects: ${list.map((l) => `${l.title} (${l.repo})`).join('; ')}`);
  const edge = img.badge(`${open} open`, HALF - 24, 29.5, T.green);
  img.badge(`${merged} merged`, edge - 8, 29.5, T.purple);
  return rows(img, list);
}

function firstIssues(T, { issueCount, nodes }) {
  const { repo } = config.featured;
  const list = nodes.map(({ title, number }) => ({ icon: 'circle-dot', tint: T.green[1], title: drawable(title, 's') || `Issue #${number}`, number }));
  const img = panel(T, 'circle-dot', 'Good first issues', `${issueCount} good first issues open in ${repo}: ${list.map((l) => l.title).join('; ')}`);
  img.badge(`${issueCount} open`, HALF - 24, 29.5, T.green);
  return list.length ? rows(img, list) : img.rule(1, 56, HALF - 2).text('None open right now. New ideas are welcome.', 24, 92, { fill: T.dim });
}

// ---------------------------------------------------------------- write them out

const { user, repository, merged, open, elsewhere, starter } = await load();
const files = {
  'banner-phone': banner(AUTO, true),
  ...Object.fromEntries(config.projects.map((p) => [`project-${p.id}-phone`, project(AUTO, p, true)])),
};
for (const [mode, T] of Object.entries(THEMES)) {
  const set = {
    banner: banner(T),
    ...Object.fromEntries(config.links.map((l) => [`link-${l.id}`, link(T, l)])),
    featured: featured(T, repository?.latestRelease?.tagName),
    illustration: illustration(T),
    ...Object.fromEntries(config.projects.map((p) => [`project-${p.id}`, project(T, p)])),
    languages: languages(T, user.repositories),
    contributions: contributions(T, user.contributionsCollection.contributionCalendar),
    'pull-requests': pullRequests(T, merged.issueCount, open.issueCount, elsewhere.nodes),
    'first-issues': firstIssues(T, starter),
  };
  for (const [name, img] of Object.entries(set)) files[`${name}-${mode}`] = img;
}
mkdirSync(outDir, { recursive: true });
for (const [name, img] of Object.entries(files)) writeFileSync(`${outDir}/${name}.svg`, String(img));
console.log(`Drew ${Object.keys(files).length} images into ${outDir}`);
