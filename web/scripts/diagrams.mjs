// The documentation's mermaid diagrams as SVG pictures for the site: GitHub draws them itself, the
// site's CSP forbids drawing them in the page. One file per diagram, light and dark in it,
// docs/images/schemas/<hash of its code>.svg; the build (site.mjs) finds them by that hash.
// To run after changing a diagram (Chrome): node scripts/diagrams.mjs
import MarkdownIt from 'markdown-it';
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { schemaFile } from '../site.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = ROOT + 'docs/images/schemas/';
const MERMAID = new URL('../node_modules/mermaid/dist/mermaid.min.js', import.meta.url).pathname;

// every diagram of docs/*.md and docs/en/*.md
const md = new MarkdownIt();
const codes = new Set();
for (const dir of ['docs/', 'docs/en/']) {
  for (const name of readdirSync(ROOT + dir).filter((f) => f.endsWith('.md'))) {
    for (const t of md.parse(readFileSync(ROOT + dir + name, 'utf8'), {})) {
      if (t.type === 'fence' && t.info.trim() === 'mermaid') codes.add(t.content);
    }
  }
}

// the site's colours (DESIGN.md): paper, sheet, ink, pencil, rule, fir green and its wash
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';
const theme = (c) => ({
  fontFamily: FONT,
  fontSize: '15px',
  background: c.bg,
  primaryColor: c.sheet,
  primaryTextColor: c.ink,
  primaryBorderColor: c.border,
  secondaryColor: c.wash,
  tertiaryColor: c.bg,
  lineColor: c.pencil,
  textColor: c.ink,
  mainBkg: c.sheet,
  nodeBorder: c.border,
  clusterBkg: c.cluster,
  clusterBorder: c.rule,
  titleColor: c.ink,
  edgeLabelBackground: c.bg,
  actorBkg: c.sheet,
  actorBorder: c.border,
  actorTextColor: c.ink,
  actorLineColor: c.rule,
  signalColor: c.ink,
  signalTextColor: c.ink,
  labelBoxBkgColor: c.sheet,
  labelBoxBorderColor: c.border,
  labelTextColor: c.ink,
  loopTextColor: c.ink,
  noteBkgColor: c.wash,
  noteBorderColor: c.green,
  noteTextColor: c.ink,
  activationBkgColor: c.wash,
  activationBorderColor: c.green,
  sequenceNumberColor: c.onGreen,
});
const LIGHT = theme({ bg: '#f6f5f2', sheet: '#ffffff', ink: '#1b1b1a', pencil: '#6b6963', rule: '#e4e2dc', border: '#cfcdc6', cluster: '#efeee9', wash: '#e3ece8', green: '#2f5d50', onGreen: '#ffffff' });
const DARK = theme({ bg: '#151515', sheet: '#1f1f1e', ink: '#ecebe7', pencil: '#9a988f', rule: '#2e2e2c', border: '#454542', cluster: '#1a1a19', wash: '#233630', green: '#7fb8a3', onGreen: '#10201b' });

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true });
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body></body></html>');
await page.addScriptTag({ path: MERMAID });

/** The diagram drawn with these colours, as an XML document (an <img> needs one). */
const draw = (code, themeVariables) =>
  page.evaluate(
    async ([code, themeVariables]) => {
      const mermaid = window.mermaid;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables,
        flowchart: { htmlLabels: false, padding: 12, nodeSpacing: 40, rankSpacing: 46 },
        sequence: { mirrorActors: false, useMaxWidth: false },
      });
      const { svg } = await mermaid.render('s', code);
      const box = document.createElement('div');
      box.innerHTML = svg;
      document.body.append(box);
      const el = box.querySelector('svg');
      const vb = el.viewBox.baseVal;
      el.removeAttribute('style');
      el.setAttribute('width', String(Math.ceil(vb.width)));
      el.setAttribute('height', String(Math.ceil(vb.height)));
      const xml = new XMLSerializer().serializeToString(el);
      box.remove();
      return xml;
    },
    [code, themeVariables],
  );

mkdirSync(OUT, { recursive: true });
const wanted = new Set();
for (const code of codes) {
  const name = schemaFile(code);
  wanted.add(name);
  if (existsSync(OUT + name) && !process.argv.includes('--force')) continue;
  const light = await draw(code, LIGHT);
  const dark = await draw(code, DARK);
  // the dark colours: the same rules (same ids), when the system is dark
  const darkStyle = /<style>([\s\S]*?)<\/style>/.exec(dark)?.[1] ?? '';
  // the page's background too: opened on its own, a dark diagram would be on white
  const svg = light.replace(/<\/style>/, `:root{background:${LIGHT.background};}@media (prefers-color-scheme: dark) {${darkStyle}:root{background:${DARK.background};}}</style>`);
  writeFileSync(OUT + name, svg);
  console.log('docs/images/schemas/' + name);
}
// the diagrams that are gone
for (const name of readdirSync(OUT)) if (!wanted.has(name)) rmSync(OUT + name);
await browser.close();
console.log(`${codes.size} schémas`);
