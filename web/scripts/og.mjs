// The pictures shown when a link to the site is shared (Open Graph, 1200 × 630): the name, the
// tagline and the three devices of the landing page, in French and in English.
//   node scripts/og.mjs        (needs Chrome; after npm run screenshots, which makes appareils*.webp)
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const images = fileURLToPath(new URL('../public/images/', import.meta.url));
const icon = readFileSync(fileURLToPath(new URL('../public/app/icon.svg', import.meta.url)), 'utf8');
const texts = {
  fr: { lead: 'Le copier-coller, en mieux.', sub: 'Un presse-papier malin, partagé, multiplateforme, chiffré de bout en bout, éphémère, sans compte, sans trace.', out: 'partage.jpg', shot: 'appareils.webp' },
  en: { lead: 'Copy-paste, only better.', sub: 'A smart clipboard: shared, cross-platform, end-to-end encrypted, ephemeral, no account, no trace.', out: 'partage-en.jpg', shot: 'appareils-en.webp' },
};

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const t of Object.values(texts)) {
  const shot = 'data:image/webp;base64,' + readFileSync(images + t.shot).toString('base64');
  await page.setContent(`<!doctype html><html><body style="margin:0">
<div style="width:1200px;height:630px;box-sizing:border-box;padding:56px 64px 0;background:#f6f5f2;color:#1b1b1a;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;overflow:hidden">
  <div style="display:flex;align-items:center;gap:18px">
    <div style="width:64px;height:64px">${icon.replace('<svg ', '<svg width="64" height="64" ')}</div>
    <div style="font-size:52px;font-weight:700;letter-spacing:-0.02em">Entre Nous</div>
  </div>
  <div style="font-size:36px;font-weight:600;margin-top:18px">${t.lead}</div>
  <div style="font-size:24px;color:#6b6963;margin-top:10px;text-align:center;max-width:960px;text-wrap:balance;line-height:1.3">${t.sub}</div>
  <img src="${shot}" style="width:860px;margin-top:26px">
</div></body></html>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.screenshot({ path: images + t.out, type: 'jpeg', quality: 86 });
  console.log('web/public/images/' + t.out);
}
await browser.close();
