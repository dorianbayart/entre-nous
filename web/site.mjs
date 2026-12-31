// The site's generated pages (web/build.mjs): "What's new", the documentation (docs/*.md), the
// articles of site/pages.mjs (comparisons, command line, self-hosting, privacy policy), the 404 page, robots.txt
// and sitemap.xml. The landing pages (/ in English, /fr/) are written by hand in public/.
import MarkdownIt from 'markdown-it';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { faq } from './site/faq.mjs';
import { pages } from './site/pages.mjs';

/** The public address of the site: canonical links, sitemap, previews of shared links. */
export const SITE = (process.env.SITE_URL ?? 'https://entrenous.0xdba.dev').replace(/\/$/, '');
const REPO = 'https://github.com/dorianbayart/entre-nous';

export const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const T = {
  fr: {
    home: '/fr/',
    switchLabel: 'English',
    footer: [
      ['/app/', 'Ouvrir l’appli web'],
      ['/fr/comparatif/', 'Comparatif'],
      ['/fr/cli/', 'Ligne de commande'],
      ['/fr/auto-hebergement/', 'Auto-hébergement'],
      ['/fr/docs/', 'Documentation'],
      ['/fr/faq/', 'Questions fréquentes'],
      ['/fr/nouveautes/', 'Nouveautés'],
      ['/fr/confidentialite/', 'Confidentialité'],
      [REPO, 'Code source'],
      ['/fr/#soutenir', 'Faire un don'],
    ],
    siteMap: 'Plan du site',
    crumbs: 'Fil d’Ariane',
    skip: 'Aller au contenu',
    licence: 'Licence AGPL',
    image: '/images/partage.jpg',
    imageAlt: 'Entre Nous, le copier-coller en mieux : aperçus, éphémère, chiffré de bout en bout, sans compte ; Mac, Android, iPhone, Windows, Linux et CLI',
    locale: 'fr_FR',
    try: 'Essayer Entre Nous',
    tryText: 'Gratuit, sans compte, sur Android, iPhone, Mac, Windows, Linux et dans le navigateur.',
    openWeb: 'Ouvrir l’appli web',
    download: 'Installer sur tes appareils',
    docs: 'Documentation',
    onGithub: 'Voir cette page sur GitHub',
  },
  en: {
    home: '/',
    switchLabel: 'Français',
    footer: [
      ['/app/', 'Open the web app'],
      ['/compare/', 'Comparison'],
      ['/cli/', 'Command line'],
      ['/self-hosting/', 'Self-hosting'],
      ['/docs/', 'Documentation'],
      ['/faq/', 'FAQ'],
      ['/changelog/', 'What’s new'],
      ['/privacy/', 'Privacy'],
      [REPO, 'Source code'],
      ['/#donate', 'Donate'],
    ],
    siteMap: 'Site map',
    crumbs: 'Breadcrumb',
    skip: 'Skip to content',
    licence: 'AGPL licence',
    image: '/images/partage-en.jpg',
    imageAlt: 'Entre Nous, copy-paste only better: previews, ephemeral, end-to-end encrypted, no account; Mac, Android, iPhone, Windows, Linux and CLI',
    locale: 'en_GB',
    try: 'Try Entre Nous',
    tryText: 'Free, no account, on Android, iPhone, Mac, Windows, Linux and in the browser.',
    openWeb: 'Open the web app',
    download: 'Install on your devices',
    docs: 'Documentation',
    onGithub: 'See this page on GitHub',
  },
};

/** The box that ends an article: open the web app or download the apps. */
export const tryBox = (lang) => {
  const t = T[lang];
  return `<aside class="box">
      <h2>${t.try}</h2>
      <p>${t.tryText}</p>
      <div class="cta">
        <a class="button primary" href="/app/">${t.openWeb}</a>
        <a class="button secondary" href="${t.home}#${lang === 'fr' ? 'installer' : 'install'}">${t.download}</a>
      </div>
    </aside>`;
};

/**
 * A page of the site. `path` and `alt` (the same page in the other language) are paths;
 * `crumbs`: [[href, label], …] above the title.
 */
export function layout({ lang, path, alt, title, description, body, crumbs = [], className = 'article', jsonLd = null }) {
  const t = T[lang];
  const other = lang === 'fr' ? 'en' : 'fr';
  const fr = lang === 'fr' ? path : alt;
  const en = lang === 'en' ? path : alt;
  const alternates = alt
    ? `
  <link rel="alternate" hreflang="fr" href="${SITE}${fr}">
  <link rel="alternate" hreflang="en" href="${SITE}${en}">
  <link rel="alternate" hreflang="x-default" href="${SITE}${en}">`
    : '';
  const crumbsHtml = crumbs.length
    ? `\n    <nav class="crumbs" aria-label="${t.crumbs}">${crumbs.map(([href, label]) => `<a href="${href}">${escapeHtml(label)}</a>`).join(' › ')}</nav>`
    : '';
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#f6f5f2" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#151515" media="(prefers-color-scheme: dark)">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${SITE}${path}">${alternates}
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Entre Nous">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${SITE}${path}">
  <meta property="og:image" content="${SITE}${t.image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${escapeHtml(t.imageAlt)}">
  <meta property="og:locale" content="${t.locale}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/app/icon-192.png">
  <link rel="stylesheet" href="/landing.css">
  <script type="module" src="/site.js"></script>${jsonLd ? `\n  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body>
<a class="skip" href="#contenu">${t.skip}</a>
<div class="page ${className}">
  <header class="topbar">
    <a class="home" href="${t.home}"><img src="/app/icon.svg" alt="" width="32" height="32">Entre&nbsp;Nous</a>
    ${alt ? `<a class="lang-switch" href="${alt}" hreflang="${other}" lang="${other}">${t.switchLabel}</a>` : ''}
  </header>
  <main id="contenu">${crumbsHtml}
${body}
  </main>
  <footer>
    <nav aria-label="${t.siteMap}">
${t.footer.map(([href, label]) => `      <a href="${href}">${label}</a>`).join('\n')}
    </nav>
    Entre&nbsp;Nous · ${t.licence}
  </footer>
</div>
</body>
</html>
`;
}

/** The title of a page, followed by the site's name when it still fits in a search result. */
const withName = (title) => (!title.includes('Entre Nous') && title.length + 13 <= 65 ? title + ' · Entre Nous' : title);

/** Breadcrumb data for search engines, from [[href, label], …] ending with the page itself. */
const breadcrumbLd = (trail) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: trail.map(([href, name], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + href })),
});

// ---------------------------------------------------------------- "What's new"

/** A change: text, **bold** and `code` only. */
const changeHtml = (s, lang) =>
  escapeHtml(
    s
      .replace(/(\w)'/g, '$1’')
      .replace(lang === 'fr' ? / ([:;?!»])/g : /$^/, '\u00a0$1')
      .replace(lang === 'fr' ? /« /g : /$^/, '«\u00a0'),
  )
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>');

function changelogPage(entries, lang) {
  const fr = lang === 'fr';
  const date = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const sections = entries
    .map((e) => `    <section class="version">
      <h2>${e.version} <span>${date(e.date)}</span></h2>
      <ul>
${e[lang].map((c) => `        <li>${changeHtml(c, lang)}</li>`).join('\n')}
      </ul>
    </section>`)
    .join('\n');
  return layout({
    lang,
    path: fr ? '/fr/nouveautes/' : '/changelog/',
    alt: fr ? '/changelog/' : '/fr/nouveautes/',
    className: 'article changelog',
    title: fr ? 'Nouveautés d’Entre Nous, version par version' : 'What’s new in Entre Nous, version by version',
    description: fr
      ? 'Ce que chaque version d’Entre Nous apporte. Les applis l’affichent aussi quand une mise à jour est proposée.'
      : 'What each version of Entre Nous brings. The apps show it too when an update is offered.',
    body: `    <h1>${fr ? 'Nouveautés' : 'What’s new'}</h1>
    <p class="intro">${fr ? 'Ce que chaque version apporte. Les applis l’affichent aussi quand une mise à jour est proposée.' : 'What each version brings. The apps show it too when an update is offered.'}</p>
${sections}
    <p><a href="${REPO}/blob/master/${fr ? 'CHANGELOG.md' : 'CHANGELOG.en.md'}">${T[lang].onGithub}</a></p>`,
  });
}

// ---------------------------------------------------------------- documentation

// docs/<name>.md (French) and docs/en/<name>.md (English), the same page in both languages
const DOCS = [
  { fr: 'utilisation', en: 'usage', frTitle: 'Guide : installer Entre Nous, associer tes appareils, partager', enTitle: 'Guide: install Entre Nous, pair your devices, share',  frText: 'installer, associer, envoyer, recevoir, réglages', enText: 'install, pair, send, receive, settings' },
  { fr: 'fonctionnement', en: 'how-it-works', frTitle: 'Comment marche un presse-papier partagé chiffré de bout en bout', enTitle: 'How an end-to-end encrypted shared clipboard works',  frText: 'serveur relais, mode local, association, retrait d’un appareil, protocole', enText: 'relay server, local mode, pairing, removing a device, protocol',
    frDescription: 'Ce qui compose Entre Nous, comment un contenu passe d’un appareil à l’autre, par le serveur ou en direct sur le même Wi‑Fi, et comment on associe un appareil.',
    enDescription: 'What Entre Nous is made of, how content goes from one device to another, through the server or directly on the same Wi‑Fi, and how a device is paired.' },
  { fr: 'securite', en: 'security', frTitle: 'Sécurité : chiffrement de bout en bout, ce que voit le serveur', enTitle: 'Security: end-to-end encryption, what the server sees',  frText: 'ce que voit le serveur, algorithmes, clés, limites connues', enText: 'what the server sees, algorithms, keys, known limitations',
    frDescription: 'Le chiffrement de bout en bout d’Entre Nous : ce que le serveur voit et ne voit pas, les algorithmes, les clés, les limites connues.',
    enDescription: 'End-to-end encryption in Entre Nous: what the server sees and doesn’t see, the algorithms, the keys, the known limitations.' },
  { fr: 'cli', en: 'cli', frTitle: 'La commande entrenous : toutes les commandes et options', enTitle: 'The entrenous command: every command and option',  frText: 'installer, envoyer, recevoir, scripts, agents d’IA', enText: 'install, send, receive, scripts, AI agents',
    frDescription: 'Installer la commande entrenous (Homebrew, npm), envoyer et recevoir depuis un terminal, s’en servir dans un script ou avec un agent d’IA.',
    enDescription: 'Install the entrenous command (Homebrew, npm), send and receive from a terminal, use it in a script or with an AI agent.' },
  { fr: 'deploiement', en: 'deployment', frTitle: 'Héberger ton serveur Entre Nous : Docker, Caddy, Traefik, nginx', enTitle: 'Host your Entre Nous server: Docker, Caddy, Traefik, nginx',  frText: 'Docker, proxy HTTPS, réglages, mises à jour', enText: 'Docker, HTTPS proxy, settings, updates',
    frDescription: 'Héberger ton propre serveur Entre Nous avec Docker, derrière Caddy, Traefik ou nginx : installation, réglages, mises à jour.',
    enDescription: 'Host your own Entre Nous server with Docker, behind Caddy, Traefik or nginx: setup, settings, updates.' },
  { fr: 'developpement', en: 'development', frTitle: 'Développer Entre Nous : code, compilation, tests', enTitle: 'Developing Entre Nous: code, builds, tests',  frText: 'structure du code, compiler chaque appli, tests', enText: 'code structure, building each app, tests',
    frDescription: 'Comment le code d’Entre Nous est organisé, compiler chaque appli (web, Mac, Android, Linux, Windows, CLI), lancer les tests, publier une version.',
    enDescription: 'How the Entre Nous code is organised, building each app (web, Mac, Android, Linux, Windows, CLI), running the tests, publishing a release.' },
];
const docPath = (lang, name) => (lang === 'fr' ? `/fr/docs/${name}/` : `/docs/${name}/`);

/** GitHub's heading anchors, so that links between the documents keep working. */
const slug = (text) => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

const md = new MarkdownIt({ html: true, typographer: true });
const QUOTES = { fr: ['«\u00a0', '\u00a0»', '“', '”'], en: '“”‘’' };
md.core.ruler.push('anchors', (state) => {
  const seen = new Map();
  state.tokens.forEach((token, i) => {
    if (token.type !== 'heading_open' || token.tag === 'h1') return;
    let id = slug(state.tokens[i + 1].children.filter((c) => c.type === 'text' || c.type === 'code_inline').map((c) => c.content).join(''));
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    if (n) id += '-' + n;
    token.attrSet('id', id);
  });
});
// tables scroll sideways on a phone, inside a frame
md.renderer.rules.table_open = (tokens, idx, options, env) => `<div class="table" tabindex="0"><table>\n`;
// code scrolls sideways too: reachable with the keyboard
const fence = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token.info.trim() === 'mermaid') return schema(tokens, idx, env);
  return fence(tokens, idx, options, env, self).replace(/^<pre>/, `<pre tabindex="0">`);
};
md.renderer.rules.table_close = () => '</table></div>\n';

/** The picture of a mermaid diagram, drawn by scripts/diagrams.mjs: named after its code. */
export const schemaFile = (code) => createHash('sha256').update(code.trim()).digest('hex').slice(0, 12) + '.svg';
const SCHEMAS = fileURLToPath(new URL('../docs/images/schemas/', import.meta.url));

/** A diagram as a picture, named after the section it illustrates; a tap opens it full size. */
function schema(tokens, idx, env) {
  const name = schemaFile(tokens[idx].content);
  if (!existsSync(SCHEMAS + name)) {
    console.warn(`schéma manquant (${env.file}) : lancer node scripts/diagrams.mjs`);
    return '';
  }
  env.schemas.add(name);
  let heading = env.title;
  for (let i = idx - 1; i >= 0; i--) {
    if (tokens[i].type === 'heading_open') {
      heading = tokens[i + 1].content;
      break;
    }
  }
  const svg = readFileSync(SCHEMAS + name, 'utf8');
  const [, width, height] = /<svg[^>]*?width="(\d+)"[^>]*?height="(\d+)"/.exec(svg) ?? [];
  const src = '/images/schemas/' + name;
  const alt = (env.lang === 'en' ? 'Diagram: ' : 'Schéma : ') + heading.replace(/'/g, '’');
  const open = env.lang === 'en' ? 'Open the diagram full size' : 'Ouvrir le schéma en grand';
  return `<figure class="diagram wide"><a href="${src}" tabindex="-1"><img src="${src}" alt="${escapeHtml(alt)}" width="${width}" height="${height}" loading="lazy"></a><figcaption><a href="${src}">${open}</a></figcaption></figure>\n`;
}

const PICTURES = fileURLToPath(new URL('./public/images/', import.meta.url));
const DOC_PICTURES = fileURLToPath(new URL('../docs/images/', import.meta.url));

/** Width and height of a WebP picture, from its header: its space is kept while it loads. */
function webpSize(file) {
  const b = readFileSync(file);
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (chunk === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
  }
  return null;
}

// a picture of the documentation: its size, and its dark twin when there is one (landing page's)
const image = md.renderer.rules.image;
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const name = (token.attrGet('src') ?? '').replace(/^\/images\//, '');
  const svg = /^[\w-]+\.svg$/.test(name) && DOC_PICTURES + name;
  if (svg && existsSync(svg)) {
    const [, w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(readFileSync(svg, 'utf8')) ?? [];
    if (w) {
      token.attrSet('width', w);
      token.attrSet('height', h);
      token.attrSet('class', 'wide'); // drawn for 960 px: its small print needs more than the text's column
    }
  }
  if (/^[\w-]+\.webp$/.test(name) && existsSync(PICTURES + name)) {
    const size = webpSize(PICTURES + name);
    if (size) {
      token.attrSet('width', String(size[0]));
      token.attrSet('height', String(size[1]));
    }
    const dark = name.replace(/(-en)?\.webp$/, (_, en) => `-sombre${en ?? ''}.webp`);
    if (existsSync(PICTURES + dark)) {
      return `<picture><source srcset="/images/${dark}" media="(prefers-color-scheme: dark)">${image(tokens, idx, options, env, self)}</picture>`;
    }
  }
  return image(tokens, idx, options, env, self);
};

/** A link or a picture of docs/<lang>/x.md, as seen from the site. */
function rewriteUrl(url, lang) {
  if (/^([a-z]+:|#|\/)/.test(url)) return url;
  const [file, hash = ''] = url.split('#');
  const anchor = hash ? '#' + hash : '';
  const name = file.split('/').pop();
  // pictures: the lighter copies of the landing page (webp), or the schemas
  if (/^images\/|\/images\//.test(file)) return '/images/' + name.replace(/\.png$/, '.webp');
  if (file.endsWith('.md')) {
    const base = name.replace(/\.md$/, '');
    const fr = DOCS.find((d) => d.fr === base);
    const en = DOCS.find((d) => d.en === base);
    if (lang === 'fr' && file.startsWith('en/') && en) return docPath('en', en.en) + anchor;
    if (lang === 'en' && file.startsWith('../') && !file.startsWith('../../') && fr) return docPath('fr', fr.fr) + anchor;
    if (lang === 'fr' && !file.includes('/') && fr) return docPath('fr', fr.fr) + anchor;
    if (lang === 'en' && !file.includes('/') && en) return docPath('en', en.en) + anchor;
  }
  // anything else of the repository (README, SECURITY.md…): on GitHub
  const fromRoot = new URL(url, `https://x/docs/${lang === 'en' ? 'en/' : ''}`).pathname.slice(1);
  return `${REPO}/blob/master/${fromRoot}`;
}

function renderDoc(source, lang, file) {
  // the link to the other language, under the title: the page has its own
  source = source.replace(/^(# .+\n)\[(English|Français)\]\([^)]+\)\n/, '$1');
  md.set({ quotes: QUOTES[lang] });
  const tokens = md.parse(source, {});
  const h1 = tokens.findIndex((t) => t.type === 'heading_open' && t.tag === 'h1');
  const title = h1 >= 0 ? tokens[h1 + 1].content : '';
  const firstParagraph = tokens.find((t, i) => t.type === 'inline' && tokens[i - 1]?.type === 'paragraph_open');
  const description = (firstParagraph?.content ?? title)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*`_]/g, '')
    .replace(/'/g, '’')
    .replace(/\s+/g, ' ')
    .trim();
  const walk = (list) => {
    for (const t of list) {
      if ((t.type === 'link_open' || t.type === 'image') && t.attrs) {
        for (const a of t.attrs) if (a[0] === 'href' || a[0] === 'src') a[1] = rewriteUrl(a[1], lang);
        if (t.type === 'image') t.attrSet('loading', 'lazy');
      }
      if (t.type === 'html_block' || t.type === 'html_inline') t.content = t.content.replace(/(src|href|srcset)="([^"]+)"/g, (_, attr, url) => `${attr}="${rewriteUrl(url, lang)}"`);
      if (t.children) walk(t.children);
    }
  };
  walk(tokens);
  const env = { lang, file, title, schemas: new Set() };
  const html = md.renderer.render(tokens, md.options, env).replace(/<th>\s*<\/th>/g, '<td></td>');
  return { title, description: description.length > 160 ? description.slice(0, 157).replace(/\s+\S*$/, '') + '…' : description, html, schemas: env.schemas };
}

// ---------------------------------------------------------------- the 404 page

const NOT_FOUND = {
  fr: {
    title: 'Page introuvable',
    sub: 'Cette page n’existe pas, ou plus.',
    home: ['/fr/', 'Aller à l’accueil'],
    links: [['/fr/docs/', 'Documentation'], ['/fr/comparatif/', 'Comparatif'], ['/fr/cli/', 'Ligne de commande'], ['/fr/nouveautes/', 'Nouveautés']],
  },
  en: {
    title: 'Page not found',
    sub: 'This page doesn’t exist, or no longer does.',
    home: ['/', 'Go to the home page'],
    links: [['/docs/', 'Documentation'], ['/compare/', 'Comparison'], ['/cli/', 'Command line'], ['/changelog/', 'What’s new']],
  },
};

const notFound = (lang) => {
  const block = (l, button) => {
    const n = NOT_FOUND[l];
    return `    <p class="sub">${n.sub}</p>
    <div class="cta"><a class="button ${button}" href="${n.home[0]}">${n.home[1]}</a></div>
    <p class="note links">${n.links.map(([href, label]) => `<a href="${href}">${label}</a>`).join(' · ')}</p>`;
  };
  const other = lang === 'fr' ? 'en' : 'fr';
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="robots" content="noindex">
  <title>${NOT_FOUND[lang].title} · Entre Nous</title>
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/landing.css">
</head>
<body>
<div class="page">
  <main class="hero">
    <img class="logo" src="/app/icon.svg" alt="" width="64" height="64">
    <h1>${NOT_FOUND[lang].title}</h1>
${block(lang, 'primary')}
    <div class="other-lang" lang="${other}">
      <h2>${NOT_FOUND[other].title}</h2>
${block(other, 'secondary')}
    </div>
  </main>
</div>
</body>
</html>
`;
};

// ---------------------------------------------------------------- everything

export async function buildSite(outdir, changelog) {
  const write = async (path, html) => {
    const dir = outdir + path.replace(/^\//, '');
    await mkdir(dir, { recursive: true });
    await writeFile(dir + 'index.html', html);
  };
  const sitemap = [['/fr/', '/']];

  await write('/fr/nouveautes/', changelogPage(changelog, 'fr'));
  await write('/changelog/', changelogPage(changelog, 'en'));
  sitemap.push(['/fr/nouveautes/', '/changelog/']);

  // the articles
  for (const page of pages) {
    for (const lang of ['fr', 'en']) {
      const p = page[lang];
      const other = page[lang === 'fr' ? 'en' : 'fr'];
      const home = T[lang].home;
      const trail = [[home, 'Entre Nous'], [p.path, p.crumb ?? p.h1]];
      await write(
        p.path,
        layout({
          lang,
          path: p.path,
          alt: other.path,
          title: p.title,
          description: p.description,
          jsonLd: breadcrumbLd(trail),
          body: `    <h1>${p.h1}</h1>
    <p class="intro">${p.intro}</p>
${p.body}${page.plain ? '' : `
    ${tryBox(lang)}`}`,
        }),
      );
    }
    sitemap.push([page.fr.path, page.en.path]);
  }

  // the frequently asked questions, with their structured data (rich results)
  for (const lang of ['fr', 'en']) {
    const p = faq[lang];
    const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const questions = [...p.body.matchAll(/<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(([, q, a]) => ({
      '@type': 'Question',
      name: text(q),
      acceptedAnswer: { '@type': 'Answer', text: text([...a.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1]).join(' ')) },
    }));
    await write(
      p.path,
      layout({
        lang,
        path: p.path,
        alt: faq[lang === 'fr' ? 'en' : 'fr'].path,
        title: p.title,
        description: p.description,
        jsonLd: { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questions },
        body: `    <h1>${p.h1}</h1>
    <p class="intro">${p.intro}</p>
${p.body}
    ${tryBox(lang)}`,
      }),
    );
  }
  sitemap.push([faq.fr.path, faq.en.path]);

  // the documentation
  const docsDir = fileURLToPath(new URL('../docs/', import.meta.url));
  if (existsSync(docsDir)) {
    for (const lang of ['fr', 'en']) {
      const other = lang === 'fr' ? 'en' : 'fr';
      const home = T[lang].home;
      const index = lang === 'fr' ? '/fr/docs/' : '/docs/';
      const items = [];
      for (const doc of DOCS) {
        const file = docsDir + (lang === 'en' ? 'en/' : '') + doc[lang] + '.md';
        if (!existsSync(file)) continue;
        const { title, description, html, schemas } = renderDoc(readFileSync(file, 'utf8'), lang, file);
        await mkdir(outdir + 'images/schemas/', { recursive: true });
        for (const name of schemas) await copyFile(SCHEMAS + name, outdir + 'images/schemas/' + name);
        const path = docPath(lang, doc[lang]);
        items.push(`      <li><a href="${path}">${escapeHtml(doc[lang + 'Title'])}</a><br><span>${doc[lang + 'Text']}</span></li>`);
        const trail = [[home, 'Entre Nous'], [index, T[lang].docs], [path, title]];
        await write(
          path,
          layout({
            lang,
            path,
            alt: docPath(other, doc[other]),
            title: withName(doc[lang + 'Title']),
            description: doc[lang + 'Description'] ?? description,
            crumbs: [trail[1]],
            jsonLd: breadcrumbLd(trail),
            body: html + `    <p><a href="${REPO}/blob/master/docs/${lang === 'en' ? 'en/' : ''}${doc[lang]}.md">${T[lang].onGithub}</a></p>`,
          }),
        );
        if (lang === 'fr') sitemap.push([path, docPath('en', doc.en)]);
      }
      await write(
        index,
        layout({
          lang,
          path: index,
          alt: lang === 'fr' ? '/docs/' : '/fr/docs/',
          title: lang === 'fr' ? 'Documentation d’Entre Nous' : 'Entre Nous documentation',
          description:
            lang === 'fr'
              ? 'Utiliser Entre Nous, comprendre comment il chiffre et transporte tes données, la ligne de commande, héberger ton serveur relais.'
              : 'Using Entre Nous, how it encrypts and carries your data, the command line, hosting your own relay server.',
          body: `    <h1>${T[lang].docs}</h1>
    <p class="intro">${
      lang === 'fr'
        ? 'Tout ce qu’il faut pour utiliser Entre&nbsp;Nous, comprendre comment il protège ce que tu partages, et héberger ton propre serveur.'
        : 'Everything you need to use Entre&nbsp;Nous, understand how it protects what you share, and host your own server.'
    }</p>
    <ul class="doc-list">
${items.join('\n')}
    </ul>`,
        }),
      );
    }
    sitemap.push(['/fr/docs/', '/docs/']);
  }

  await writeFile(outdir + '404.html', notFound('en'));
  await mkdir(outdir + 'fr', { recursive: true });
  await writeFile(outdir + 'fr/404.html', notFound('fr'));
  await writeFile(outdir + 'robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
  const urls = sitemap.flatMap(([fr, en]) =>
    [fr, en].map(
      (loc) => `  <url>
    <loc>${SITE}${loc}</loc>
    <xhtml:link rel="alternate" hreflang="fr" href="${SITE}${fr}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${en}"/>
  </url>`,
    ),
  );
  await writeFile(
    outdir + 'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`,
  );
}
