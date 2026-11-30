#!/usr/bin/env node
// Builds the website from src/ into dist/, every page as ONE self-contained file (styles, scripts, font,
// parchment and all card images inlined) – works offline via file://.
//   src/index.html → dist/index.html        rules
//   src/play.html  → dist/play/index.html   online game against bots (embeds the simulator's engine)
'use strict';
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, 'src'), dist = path.join(__dirname, 'dist');
const read = (p) => fs.readFileSync(path.join(src, p), 'utf8');
const MIME = { '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
const dataUri = (p) => 'data:' + MIME[path.extname(p)] + ';base64,' + fs.readFileSync(path.join(src, p)).toString('base64');

const cards = {};
for (const f of fs.readdirSync(path.join(src, 'assets/cards')).sort()) cards[f] = dataUri('assets/cards/' + f);
const cardData = '<script>window.ERR_CARD_DATA=' + JSON.stringify(cards) + ';</script>';

function build(page, out) {
  let html = read(page);
  // styles, with every asset url inlined
  html = html.replace(/<link rel="stylesheet" href="([^"]+\.css)">/g, (m, p) =>
    '<style>\n' + read(p).replace(/url\('(assets\/[^']+)'\)/g, (m2, a) => "url('" + dataUri(a) + "')") + '\n</style>');
  html = html.replace('<!--CARDDATA-->', () => cardData);
  // scripts: own ones (js/…) and the simulator's engine (../../simulation/src/…)
  html = html.replace(/<script src="([^"]+\.js)"><\/script>/g, (m, p) => {
    const js = read(p);
    if (/<\/script/i.test(js)) throw new Error(p + ' contains </script>');
    return '<script>\n// ---- ' + path.relative(path.join(__dirname, '..'), path.join(src, p)).replace(/\\/g, '/') + '\n' + js + '\n</script>';
  });
  if (/(src|href)="(js|assets|\.\.\/\.\.)\//.test(html)) throw new Error(page + ': an asset was not inlined');
  const file = path.join(dist, out);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  console.log('website/dist/' + out + ' written (' + Math.round(html.length / 1024) + ' KB)');
}

build('index.html', 'index.html');
build('play.html', 'play/index.html');
// link-preview images (rendered by tools/og.js) are served next to the pages
for (const f of fs.readdirSync(path.join(src, 'og'))) fs.copyFileSync(path.join(src, 'og', f), path.join(dist, f));
