// Comparisons with other tools (site/pages.mjs). Facts checked in December 2026 on the official
// sites and help pages of each product; keep them dated, sober and fair, and fix them when they change.

const ISSUES = 'https://github.com/dorianbayart/entre-nous/issues';

// ---------------------------------------------------------------- the table

const rows = {
  fr: [
    ['Entre Nous', 'Android, iPhone, Mac, Windows, Linux, navigateur, CLI', 'Non', 'Oui, et en direct sur le même Wi&#8209;Fi', 'Oui', 'Oui, sur tous tes appareils, effacé après la durée de ton choix (24&nbsp;h au plus en version gratuite)', 'Oui (AGPL)'],
    ['AirDrop', 'iPhone, iPad, Mac&nbsp;; certains Android récents par Quick Share', 'Non, ou compte Apple (mode Contacts)', 'Non, à proximité', 'Oui, en direct d’un appareil à l’autre', 'Non', 'Non'],
    ['Presse-papiers universel', 'Mac, iPhone, iPad', 'Le même compte Apple', 'Non, à proximité', 'Oui, selon Apple', 'Le dernier élément copié', 'Non'],
    ['Quick Share', 'Android, Chromebook, Windows', 'Compte Google selon le mode', 'Non, à proximité', 'Oui, selon Google', 'Non', 'Non'],
    ['Lien avec Windows', 'PC Windows avec un Android ou un iPhone', 'Compte Microsoft', 'Oui', 'Non documenté', 'Le dernier élément, sur certains Android', 'Non'],
    ['KDE Connect', 'Linux, Windows, Mac, Android, iPhone (limité)', 'Non', 'Réseau local (ou VPN)', 'Chiffré (TLS)', 'Presse-papier texte, sans historique', 'Oui (GPL)'],
    ['LocalSend', 'Windows, Mac, Linux, Android, iPhone', 'Non', 'Réseau local seulement', 'Chiffré (HTTPS), désactivable', 'Non', 'Oui (Apache 2.0)'],
    ['PairDrop', 'Navigateur', 'Non', 'Oui, pour les appareils associés', 'Chiffré en transit, il faut faire confiance au serveur', 'Non', 'Oui (GPL)'],
    ['Pushbullet', 'Android (plus d’appli iPhone)', 'Compte Google', 'Oui, par ses serveurs', 'En option, pas pour les fichiers', 'Historique des envois sur le compte', 'Non'],
  ],
  en: [
    ['Entre Nous', 'Android, iPhone, Mac, Windows, Linux, browser, CLI', 'No', 'Yes, and directly on the same Wi&#8209;Fi', 'Yes', 'Yes, on all your devices, deleted after the time you choose (24&nbsp;h at most in the free version)', 'Yes (AGPL)'],
    ['AirDrop', 'iPhone, iPad, Mac; some recent Android phones through Quick Share', 'No, or Apple Account (Contacts mode)', 'No, nearby only', 'Yes, directly from one device to the other', 'No', 'No'],
    ['Universal Clipboard', 'Mac, iPhone, iPad', 'The same Apple Account', 'No, nearby only', 'Yes, according to Apple', 'The last item copied', 'No'],
    ['Quick Share', 'Android, Chromebook, Windows', 'Google account depending on the mode', 'No, nearby only', 'Yes, according to Google', 'No', 'No'],
    ['Phone Link', 'Windows PC with an Android phone or an iPhone', 'Microsoft account', 'Yes', 'Not documented', 'The last item, on some Android phones', 'No'],
    ['KDE Connect', 'Linux, Windows, Mac, Android, iPhone (limited)', 'No', 'Local network (or VPN)', 'Encrypted (TLS)', 'Text clipboard, no history', 'Yes (GPL)'],
    ['LocalSend', 'Windows, Mac, Linux, Android, iPhone', 'No', 'Local network only', 'Encrypted (HTTPS), can be turned off', 'No', 'Yes (Apache 2.0)'],
    ['PairDrop', 'Browser', 'No', 'Yes, for paired devices', 'Encrypted in transit, you have to trust the server', 'No', 'Yes (GPL)'],
    ['Pushbullet', 'Android (no more iPhone app)', 'Google account', 'Yes, through its servers', 'Optional, not for files', 'Push history kept on the account', 'No'],
  ],
};

const heads = {
  fr: ['', 'Appareils', 'Compte', 'À distance, par internet', 'Chiffré de bout en bout', 'Historique partagé', 'Open source'],
  en: ['', 'Devices', 'Account', 'Remotely, over the internet', 'End-to-end encrypted', 'Shared history', 'Open source'],
};

const table = (lang, only = null) => {
  const list = only ? only.map((name) => rows[lang].find((r) => r[0] === name)) : rows[lang];
  return `    <div class="table compare wide" tabindex="0"><table>
      <thead><tr><td></td>${heads[lang].slice(1).map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
      <tbody>
${list.map((r, i) => `        <tr${i === 0 ? ' class="us"' : ''}><th scope="row">${r[0]}</th>${r.slice(1).map((c, j) => `<td data-label="${heads[lang][j + 1]}">${c}</td>`).join('')}</tr>`).join('\n')}
      </tbody>
    </table></div>`;
};

const checked = {
  fr: `<p class="note">Informations vérifiées en décembre&nbsp;2026 sur les sites et les pages d’aide officiels de chaque outil. Une erreur, un changement&nbsp;? <a href="${ISSUES}">Signale-le sur GitHub</a>.</p>`,
  en: `<p class="note">Facts checked in December&nbsp;2026 on each tool’s official site and help pages. Spotted a mistake or a change? <a href="${ISSUES}">Report it on GitHub</a>.</p>`,
};

// ---------------------------------------------------------------- the pages

const comparison = {
  fr: {
    path: '/fr/comparatif/',
    title: 'Entre Nous face à AirDrop, KDE Connect, LocalSend, Pushbullet',
    description:
      'Entre Nous comparé à AirDrop, Quick Share, Lien avec Windows, KDE Connect, LocalSend, PairDrop et Pushbullet pour partager entre téléphone et ordinateur.',
    crumb: 'Comparatif',
    h1: 'Entre Nous comparé à AirDrop, KDE&nbsp;Connect, LocalSend et les autres',
    intro:
      'Chaque outil a ses points forts. Voici ce que chacun sait faire, pour choisir celui qui marche avec tes appareils.',
    body: `${table('fr')}
    ${checked.fr}

    <h2>Tous tes appareils sont Apple&nbsp;?</h2>
    <p>AirDrop et le Presse-papiers universel sont déjà là, sans rien installer. Ils marchent à proximité,
      et le Presse-papiers universel ne garde que le dernier élément copié. Entre&nbsp;Nous devient utile dès
      qu’un PC, un téléphone Android ou un serveur s’en mêle, ou quand tes appareils sont loin l’un de l’autre.
      <a href="/fr/alternative-airdrop/">Entre&nbsp;Nous comme alternative à AirDrop</a></p>

    <h2>Un PC Windows et un téléphone Android&nbsp;?</h2>
    <p>Quick Share envoie des fichiers à proximité&nbsp;; Lien avec Windows demande un compte Microsoft et ne partage
      le presse-papier qu’avec certains Android (Samsung, HONOR, OPPO…), jamais avec un iPhone. Entre&nbsp;Nous
      partage le presse-papier et les fichiers avec n’importe quel Android, iPhone ou Mac, sans compte.</p>

    <h2>KDE&nbsp;Connect ou LocalSend&nbsp;?</h2>
    <p>Ce sont deux très bons logiciels libres, pensés pour le réseau local&nbsp;: ils ne passent pas par internet.
      KDE Connect fait bien plus que partager (notifications, télécommande, SMS sur Android). LocalSend envoie
      des fichiers d’un appareil à l’autre, à la demande. Entre&nbsp;Nous marche aussi quand tes appareils ne sont pas
      sur le même réseau, et garde un historique commun à tous tes appareils&nbsp;; sur le même Wi-Fi, il envoie
      aussi en direct.</p>

    <h2>PairDrop ou Snapdrop&nbsp;?</h2>
    <p>PairDrop envoie des fichiers d’un navigateur à l’autre, sur le réseau local ou entre appareils associés.
      Sa documentation le dit&nbsp;: il faut faire confiance à son serveur. Il ne garde pas d’historique. Snapdrop,
      racheté par LimeWire en&nbsp;2025, n’évolue plus sous sa forme d’origine.</p>

    <h2>Pushbullet&nbsp;?</h2>
    <p>Pushbullet demande un compte Google et réserve le copier-coller
      universel à sa version Pro. Son chiffrement de bout en bout est optionnel et ne couvre pas les fichiers.
      <a href="/fr/alternative-pushbullet/">Entre&nbsp;Nous comme alternative à Pushbullet</a></p>

    <h2>Depuis un terminal&nbsp;?</h2>
    <p>croc et magic-wormhole envoient un fichier d’un terminal à un autre, chiffré de bout en bout, avec un code à
      recopier. La commande <strong>entrenous</strong> envoie vers ton téléphone et tes autres appareils, sans code
      à recopier à chaque envoi. <a href="/fr/cli/">Envoyer un fichier du terminal vers ton téléphone</a></p>`,
  },
  en: {
    path: '/compare/',
    title: 'Entre Nous vs AirDrop, KDE Connect, LocalSend, Pushbullet',
    description:
      'Entre Nous compared with AirDrop, Quick Share, Phone Link, KDE Connect, LocalSend, PairDrop and Pushbullet for sharing between phone and computer.',
    crumb: 'Comparison',
    h1: 'Entre Nous compared with AirDrop, KDE&nbsp;Connect, LocalSend and others',
    intro: 'Each tool has its strengths. Here is what each one can do, so you can pick the one that works with your devices.',
    body: `${table('en')}
    ${checked.en}

    <h2>All your devices are Apple?</h2>
    <p>AirDrop and Universal Clipboard are already there, with nothing to install. They work nearby, and
      Universal Clipboard only keeps the last item you copied. Entre&nbsp;Nous becomes useful as soon as a PC, an
      Android phone or a server joins in, or when your devices are far apart.
      <a href="/airdrop-alternative/">Entre&nbsp;Nous as an AirDrop alternative</a></p>

    <h2>A Windows PC and an Android phone?</h2>
    <p>Quick Share sends files nearby; Phone Link needs a Microsoft account and only shares the clipboard with
      some Android phones (Samsung, HONOR, OPPO…), never with an iPhone. Entre&nbsp;Nous shares the clipboard and
      files with any Android phone, iPhone or Mac, with no account.</p>

    <h2>KDE&nbsp;Connect or LocalSend?</h2>
    <p>Both are excellent free software, made for the local network: they don’t go over the internet.
      KDE Connect does much more than sharing (notifications, remote control, SMS on Android). LocalSend sends
      files from one device to another, on demand. Entre&nbsp;Nous also works when your devices are on different
      networks, and keeps one history for all your devices; on the same Wi-Fi, it also sends directly.</p>

    <h2>PairDrop or Snapdrop?</h2>
    <p>PairDrop sends files from one browser to another, on the local network or between paired devices. Its
      documentation says it plainly: you have to trust its server. It keeps no history. Snapdrop, bought by
      LimeWire in 2025, no longer evolves in its original form.</p>

    <h2>Pushbullet?</h2>
    <p>Pushbullet needs a Google account and keeps universal copy-paste for
      its Pro version. Its end-to-end encryption is optional and doesn’t cover files.
      <a href="/pushbullet-alternative/">Entre&nbsp;Nous as a Pushbullet alternative</a></p>

    <h2>From a terminal?</h2>
    <p>croc and magic-wormhole send a file from one terminal to another, end-to-end encrypted, with a code to
      type on the other side. The <strong>entrenous</strong> command sends to your phone and your other devices,
      with no code to type for each transfer. <a href="/cli/">Send a file from the terminal to your phone</a></p>`,
  },
};

const airdrop = {
  fr: {
    path: '/fr/alternative-airdrop/',
    title: 'Alternative à AirDrop pour Android, Windows et Linux · Entre Nous',
    description:
      'Envoie photos, textes et fichiers entre iPhone et PC, Android et Mac, ou tous tes appareils, même à distance. Chiffré de bout en bout, sans compte, gratuit.',
    crumb: 'Alternative à AirDrop',
    h1: 'Une alternative à AirDrop entre Android, iPhone, Mac et PC',
    intro:
      'AirDrop est fait pour des appareils Apple proches l’un de l’autre. Entre&nbsp;Nous relie tous tes appareils, quelle que soit leur marque, chez toi comme à distance.',
    body: `    <h2>Ce que tu peux faire</h2>
    <ul>
      <li><strong>De l’iPhone vers un PC Windows</strong>&nbsp;: une photo prise sur ton iPhone arrive sur ton PC, sans perte de qualité.</li>
      <li><strong>D’Android vers un Mac</strong>&nbsp;: <strong>Partager → Entre&nbsp;Nous</strong> depuis n’importe quelle appli, et c’est dans la barre des menus du Mac.</li>
      <li><strong>Du PC vers le téléphone</strong>&nbsp;: ce que tu copies sur l’ordinateur est déjà sur ton téléphone.</li>
      <li><strong>À distance</strong>&nbsp;: au bureau, en 4G, sur un autre réseau, ça marche pareil. Sur le même Wi-Fi, ça passe en direct, donc plus vite.</li>
      <li><strong>Un historique commun</strong>&nbsp;: tout ce que tu partages reste visible sur tous tes appareils, jusqu’à son expiration.</li>
    </ul>

    <h2>AirDrop et Entre&nbsp;Nous, côte à côte</h2>
${table('fr', ['Entre Nous', 'AirDrop', 'Presse-papiers universel', 'Quick Share'])}
    ${checked.fr}

    <h2>Et Quick Share, maintenant compatible avec AirDrop&nbsp;?</h2>
    <p>Depuis fin&nbsp;2025, certains Android récents (Pixel&nbsp;8a et plus récents, certains Samsung, Xiaomi, OnePlus…)
      échangent avec AirDrop, à proximité, quand l’iPhone accepte tout le monde pendant 10&nbsp;minutes. Rien pour Windows
      ni Linux, et pas de presse-papier partagé. Entre&nbsp;Nous marche avec tous ces appareils, et avec ton PC.</p>

    <h2>Ce qu’AirDrop fait mieux</h2>
    <p>Il est déjà installé sur chaque appareil Apple et marche sans aucun réseau. Sur iPhone, Entre&nbsp;Nous est une
      appli web à ajouter à l’écran d’accueil&nbsp;: elle n’apparaît pas dans le menu <strong>Partager</strong>, et il
      faut toucher <strong>Copier</strong> pour mettre un élément reçu dans le presse-papier.</p>

    <p><a class="more" href="/fr/comparatif/">Le comparatif complet&nbsp;: KDE Connect, LocalSend, Lien avec Windows, Pushbullet…</a></p>`,
  },
  en: {
    path: '/airdrop-alternative/',
    title: 'AirDrop alternative for Android, Windows and Linux · Entre Nous',
    description:
      'Send photos, text and files between iPhone and Windows PC, Android and Mac, or any devices, even remotely. End-to-end encrypted, no account, free.',
    crumb: 'AirDrop alternative',
    h1: 'An AirDrop alternative across Android, iPhone, Mac and PC',
    intro:
      'AirDrop is made for Apple devices close to each other. Entre&nbsp;Nous connects all your devices, whatever their brand, at home or remotely.',
    body: `    <h2>What you can do</h2>
    <ul>
      <li><strong>From iPhone to a Windows PC</strong>: a photo taken on your iPhone lands on your PC, in full quality.</li>
      <li><strong>From Android to a Mac</strong>: <strong>Share → Entre&nbsp;Nous</strong> from any app, and it’s in the Mac’s menu bar.</li>
      <li><strong>From PC to phone</strong>: what you copy on the computer is already on your phone.</li>
      <li><strong>Remotely</strong>: at the office, on 4G, on another network, it works the same. On the same Wi-Fi, it goes direct, so it’s faster.</li>
      <li><strong>One shared history</strong>: everything you share stays visible on all your devices until it expires.</li>
    </ul>

    <h2>AirDrop and Entre&nbsp;Nous, side by side</h2>
${table('en', ['Entre Nous', 'AirDrop', 'Universal Clipboard', 'Quick Share'])}
    ${checked.en}

    <h2>What about Quick Share, now compatible with AirDrop?</h2>
    <p>Since late 2025, some recent Android phones (Pixel&nbsp;8a and later, some Samsung, Xiaomi, OnePlus…) exchange
      files with AirDrop, nearby, when the iPhone accepts everyone for 10&nbsp;minutes. Nothing for Windows or Linux,
      and no shared clipboard. Entre&nbsp;Nous works with all these devices, and with your PC.</p>

    <h2>What AirDrop does better</h2>
    <p>It’s already on every Apple device and works with no network at all. On iPhone, Entre&nbsp;Nous is a web app
      you add to your Home Screen: it doesn’t show up in the <strong>Share</strong> menu, and you have to tap
      <strong>Copy</strong> to put a received item on the clipboard.</p>

    <p><a class="more" href="/compare/">The full comparison: KDE Connect, LocalSend, Phone Link, Pushbullet…</a></p>`,
  },
};

const pushbullet = {
  fr: {
    path: '/fr/alternative-pushbullet/',
    title: 'Alternative à Pushbullet, chiffrée et sans compte · Entre Nous',
    description:
      'Partage le presse-papier, les liens et les fichiers entre téléphone et ordinateur, sans compte Google. Chiffré de bout en bout, gratuit.',
    crumb: 'Alternative à Pushbullet',
    h1: 'Une alternative à Pushbullet, chiffrée et sans compte',
    intro:
      'Envoyer un lien, une photo ou un fichier de ton téléphone à ton ordinateur, et l’inverse, sans compte et sans que le serveur puisse rien lire.',
    body: `    <h2>Ce qui change avec Entre&nbsp;Nous</h2>
    <ul>
      <li><strong>Aucun compte</strong>&nbsp;: tes appareils s’associent en scannant un QR&nbsp;code. Ni Google, ni e-mail, ni mot de passe.</li>
      <li><strong>Tout est chiffré de bout en bout</strong>&nbsp;: textes, liens, photos et fichiers. Le serveur ne voit que des données illisibles.</li>
      <li><strong>Un dossier s’envoie aussi facilement qu’un fichier</strong>. La version gratuite donne 25&nbsp;Mo à chaque groupe sur le serveur public&nbsp;; avec le réglage «&nbsp;Réseau local uniquement&nbsp;», pas de limite de taille.</li>
      <li><strong>Le presse-papier partagé est gratuit</strong>&nbsp;: sur Mac, Windows et Linux, ce que tu copies arrive tout seul sur tes autres appareils.</li>
      <li><strong>Sur iPhone aussi</strong>, avec l’appli web, et dans un terminal avec la commande <strong>entrenous</strong>.</li>
      <li><strong>Rien ne traîne</strong>&nbsp;: tout s’efface après la durée de ton choix, 24&nbsp;heures au plus dans la version gratuite.</li>
    </ul>

    <h2>Pushbullet et Entre&nbsp;Nous, côte à côte</h2>
${table('fr', ['Entre Nous', 'Pushbullet', 'KDE Connect', 'Lien avec Windows'])}
    ${checked.fr}

    <h2>Ce que Pushbullet fait et pas Entre&nbsp;Nous</h2>
    <p>Pushbullet affiche les notifications du téléphone sur l’ordinateur et permet d’envoyer des SMS depuis le PC.
      Entre&nbsp;Nous ne fait ni l’un ni l’autre&nbsp;: il partage ce que tu choisis de partager, et rien d’autre.</p>

    <h2>Passer de Pushbullet à Entre&nbsp;Nous</h2>
    <ol class="steps">
      <li>Installe Entre&nbsp;Nous sur ton téléphone Android, ou ouvre l’appli web.</li>
      <li>Sur l’ordinateur, installe l’appli (Mac, Windows, Linux) ou ouvre l’appli web, puis scanne le QR&nbsp;code avec le téléphone.</li>
      <li>Sur Android, <strong>Partager → Entre&nbsp;Nous</strong> remplace <strong>Partager → Pushbullet</strong>.</li>
    </ol>

    <p><a class="more" href="/fr/comparatif/">Le comparatif complet&nbsp;: AirDrop, KDE Connect, LocalSend, PairDrop…</a></p>`,
  },
  en: {
    path: '/pushbullet-alternative/',
    title: 'Pushbullet alternative, encrypted, no account · Entre Nous',
    description:
      'Share the clipboard, links and files between phone and computer, with no Google account. End-to-end encrypted, free and open source.',
    crumb: 'Pushbullet alternative',
    h1: 'A Pushbullet alternative, encrypted and with no account',
    intro:
      'Send a link, a photo or a file from your phone to your computer, and back, with no account and without the server being able to read anything.',
    body: `    <h2>What changes with Entre&nbsp;Nous</h2>
    <ul>
      <li><strong>No account</strong>: your devices pair by scanning a QR&nbsp;code. No Google, no email, no password.</li>
      <li><strong>Everything is end-to-end encrypted</strong>: text, links, photos and files. The server only ever sees unreadable data.</li>
      <li><strong>A folder is as easy to send as a file</strong>. The free version gives each group 25&nbsp;MB on the public server; when the group is set to “Local network only”, there is no size limit.</li>
      <li><strong>The shared clipboard is free</strong>: on Mac, Windows and Linux, what you copy shows up on your other devices by itself.</li>
      <li><strong>On iPhone too</strong>, with the web app, and in a terminal with the <strong>entrenous</strong> command.</li>
      <li><strong>Nothing lingers</strong>: everything is deleted after the time you choose, 24&nbsp;hours at most in the free version.</li>
    </ul>

    <h2>Pushbullet and Entre&nbsp;Nous, side by side</h2>
${table('en', ['Entre Nous', 'Pushbullet', 'KDE Connect', 'Phone Link'])}
    ${checked.en}

    <h2>What Pushbullet does and Entre&nbsp;Nous doesn’t</h2>
    <p>Pushbullet shows your phone’s notifications on the computer and lets you send text messages from the PC.
      Entre&nbsp;Nous does neither: it shares what you choose to share, and nothing else.</p>

    <h2>Moving from Pushbullet to Entre&nbsp;Nous</h2>
    <ol class="steps">
      <li>Install Entre&nbsp;Nous on your Android phone, or open the web app.</li>
      <li>On the computer, install the app (Mac, Windows, Linux) or open the web app, then scan the QR&nbsp;code with the phone.</li>
      <li>On Android, <strong>Share → Entre&nbsp;Nous</strong> replaces <strong>Share → Pushbullet</strong>.</li>
    </ol>

    <p><a class="more" href="/compare/">The full comparison: AirDrop, KDE Connect, LocalSend, PairDrop…</a></p>`,
  },
};

export const compare = [comparison, airdrop, pushbullet];

