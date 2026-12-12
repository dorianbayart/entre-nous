// Landing page: QR code to open this page on a phone, install help for the visitor's
// device, and the downloads (size, or unavailable).
import qrcode from 'qrcode-generator';
import './site';

// the page is French (/, /fr/) or English (/en/): its few texts written from here follow it
const en = document.documentElement.lang === 'en';

// the visitor's device, named by platform.js before the page showed (landing.css put its download
// first and hid the others); here its download comes first in the page too, for the keyboard
const platform = document.documentElement.dataset.platform ?? 'other';
const mine = document.getElementById(platform);
if (mine?.classList.contains('download')) mine.parentElement!.prepend(mine);
document.querySelector<HTMLDetailsElement>(`details[data-platform="${platform}"]`)?.setAttribute('open', '');

// the QR code, on a computer only (a phone hides it)
const img = document.getElementById('qr') as HTMLImageElement | null;
if (img && (platform === 'mac' || platform === 'windows' || platform === 'linux' || platform === 'other')) {
  const qr = qrcode(0, 'M');
  qr.addData(location.origin + '/'); // the phone gets its own download (APK) or the web app
  qr.make();
  // drawn at twice its size on screen (3 px a module, 2 modules of margin): sharp on any screen
  img.width = img.height = (qr.getModuleCount() + 4) * 3;
  img.src = qr.createDataURL(6, 12);
}

// a link to an install section (#installer-mac, #install-mac…) opens it
const openTarget = () => {
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (target instanceof HTMLDetailsElement) target.open = true;
};
openTarget();
addEventListener('hashchange', openTarget);

// The demo film: plays while on screen, never for those who ask for less motion (they get the
// still), and can be paused.
const video = document.getElementById('demo') as HTMLVideoElement | null;
const toggle = document.querySelector<HTMLButtonElement>('.demo-toggle');
// (nor on a connection the visitor wants to spare: the still stays)
const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
if (video && toggle && !saveData && !matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
  let paused = false; // by the visitor
  const show = () => {
    video.parentElement!.classList.toggle('paused', paused);
    toggle.setAttribute('aria-label', (paused ? toggle.dataset.play : toggle.dataset.pause) ?? '');
  };
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    paused = !paused;
    if (paused) video.pause();
    else video.play().catch(() => {});
    show();
  });
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !paused) video.play().catch(() => {});
    else video.pause();
  }, { threshold: 0.25 }).observe(video);
  show();
}

// Donations: how far they are from their monthly goal (Liberapay, asked by the relay); shown only
// once a goal is set.
type Funding = { receiving: number; goal: number | null; currency: string };
fetch('/funding.json')
  .then((res) => (res.ok ? (res.json() as Promise<Funding>) : null))
  .catch(() => null)
  .then((f) => {
    const box = document.getElementById('funding');
    if (!box || !f || !f.goal) return;
    const pct = Math.min(100, Math.round((f.receiving / f.goal) * 100));
    const money = (n: number) =>
      new Intl.NumberFormat(en ? 'en' : 'fr', { style: 'currency', currency: f.currency, maximumFractionDigits: 0 }).format(n);
    const note = box.querySelector('.note')!;
    // below 10 %, the goal alone: a nearly empty gauge says nothing useful
    if (pct < 10) {
      note.textContent = en
        ? `Goal: ${money(f.goal)} a month to pay for the server.`
        : `Objectif : ${money(f.goal)} par mois pour payer le serveur.`;
      box.hidden = false;
      return;
    }
    const meter = box.querySelector<HTMLElement>('.meter')!;
    meter.hidden = false;
    (meter.querySelector('span') as HTMLElement).style.width = pct + '%';
    note.textContent =
      pct >= 100
        ? en
          ? `Goal reached (${money(f.goal)} a month), thank you!`
          : `Objectif atteint (${money(f.goal)} par mois), merci !`
        : en
          ? `${pct}% of the goal: ${money(f.receiving)} of ${money(f.goal)} a month.`
          : `${pct} % de l'objectif : ${money(f.receiving)} sur ${money(f.goal)} par mois.`;
    box.hidden = false;
  });

// Downloads, from the latest release on GitHub: their size (known to the relay, which checks the
// release), or "coming soon" when the release does not have the file yet.
type Release = { version: string; files: Record<string, number> };
fetch('/release.json')
  .then((res) => (res.ok ? (res.json() as Promise<Release>) : null))
  .catch(() => null)
  .then((release) => {
    if (!release) return; // unknown: the links stay as they are
    const version = document.getElementById('version');
    if (version) {
      version.textContent = 'Version ' + release.version; // a link to "What's new"
      version.hidden = false;
    }
    for (const [id, label] of [
      ['mac', 'Mac'],
      ['android', 'Android'],
      ['windows', 'Windows'],
      ['linux', 'Linux'],
    ]) {
      const link = document.getElementById(id) as HTMLAnchorElement | null;
      const note = document.getElementById(id + '-note');
      if (!link || !note) continue;
      const size = release.files[link.href.split('/').pop()!];
      if (!size) {
        link.classList.add('disabled');
        link.removeAttribute('href');
        note.textContent = en ? `${label} app available for download soon.` : `Appli ${label} bientôt disponible au téléchargement.`;
        continue;
      }
      const mb = (size / 1024 / 1024).toFixed(1);
      const human = size < 1024 * 1024 ? `${Math.round(size / 1024)} ${en ? 'KB' : 'Ko'}` : en ? `${mb} MB` : `${mb.replace('.', ',')} Mo`;
      const slot = note.querySelector('.size'); // where the size goes, when not at the end
      if (slot) slot.textContent = ' · ' + human;
      else note.append(' · ' + human);
    }
  });
