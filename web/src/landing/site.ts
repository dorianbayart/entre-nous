// Every page of the site: a Copy button on each command, and the pictures that open full size
// open the one on screen (the dark one in dark mode).

const en = document.documentElement.lang === 'en';

for (const pre of document.querySelectorAll<HTMLPreElement>('main pre, .hero pre')) {
  const box = document.createElement('div');
  box.className = 'code';
  pre.replaceWith(box);
  box.append(pre);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy';
  const label = en ? 'Copy' : 'Copier';
  button.textContent = label;
  button.addEventListener('click', () => {
    navigator.clipboard.writeText(pre.innerText.replace(/\n$/, '')).then(
      () => {
        button.textContent = en ? 'Copied' : 'Copié';
        setTimeout(() => (button.textContent = label), 2000);
      },
      () => {},
    );
  });
  box.append(button);
}

for (const link of document.querySelectorAll<HTMLAnchorElement>('a.figure')) {
  link.addEventListener('click', () => {
    const img = link.querySelector('img');
    if (img?.currentSrc) link.href = img.currentSrc;
  });
}

// a link to a question or an install section (#install-mac…) opens it
const openTarget = () => {
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (target instanceof HTMLDetailsElement) target.open = true;
};
openTarget();
addEventListener('hashchange', openTarget);
