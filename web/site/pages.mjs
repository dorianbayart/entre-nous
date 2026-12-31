// The site's articles (site.mjs): one entry per page, in French and in English. `body` is HTML,
// under the title (h1) and its introduction; the box "Try Entre Nous" closes every page
// but the `plain` ones.
import { compare } from './compare.mjs';
import { privacy } from './privacy.mjs';

const code = (s) => `<pre tabindex="0"><code>${s}</code></pre>`;

const cli = {
  fr: {
    path: '/fr/cli/',
    title: 'Envoyer un fichier du terminal vers ton téléphone · CLI et MCP · Entre Nous',
    description:
      'La commande entrenous et son serveur MCP envoient fichiers et textes d’un terminal, d’un script ou d’un assistant d’IA (Claude, Codex…) vers ton téléphone, chiffrés de bout en bout. Sans compte.',
    crumb: 'Ligne de commande',
    h1: 'Envoyer un fichier du terminal vers ton téléphone',
    intro:
      'La commande <strong>entrenous</strong> envoie et reçoit des fichiers et des textes depuis un terminal, chiffrés de bout en bout comme dans l’appli. Sur ton ordinateur, sur un serveur, dans un script ou avec un agent d’IA.',
    body: `    ${code(`$ entrenous send rapport.pdf
✓ Envoyé à « Mes appareils » : rapport.pdf (2,1 Mo)
$ entrenous wait
Bonjour depuis le téléphone`)}

    <h2>Installer</h2>
    <p>Sur Mac ou Linux, avec Homebrew&nbsp;:</p>
    ${code('brew install dorianbayart/tap/entrenous')}
    <p>Sur Windows, ou partout ailleurs, avec npm (Node.js&nbsp;22 ou plus récent). La commande tient en un seul fichier, sans dépendance.</p>
    ${code('npm install -g https://github.com/dorianbayart/entre-nous/releases/latest/download/entrenous-cli.tgz')}

    <h2>Rejoindre ton groupe</h2>
    <p>Sur un appareil déjà associé, ouvre <strong>Réglages → Inviter un appareil</strong> et copie le lien
      affiché sous le QR&nbsp;code. Mets-le entre apostrophes&nbsp;: sans elles, le shell interprète le <code>#</code>.</p>
    ${code(`entrenous join '<span class="ph">lien d’invitation</span>'`)}
    <p>Ou commence dans le terminal&nbsp;: <code>entrenous create</code> crée un groupe, puis <code>entrenous invite</code>
      affiche un QR&nbsp;code à scanner avec ton téléphone.</p>

    <h2>Envoyer et recevoir</h2>
    ${code(`entrenous send photo.jpg notes.pdf     # des fichiers
entrenous send ~/Photos/Vacances/      # un dossier, en un seul envoi
entrenous send -m "le code : 4821"     # un texte
git log -5 | entrenous send            # ce qui arrive sur l’entrée standard
entrenous list                         # l’historique
entrenous get                          # le dernier élément
entrenous wait                         # attend le prochain envoi d’un autre appareil`)}
    <p>Ce que tu envoies apparaît aussitôt sur ton téléphone, ton Mac ou ton PC, comme une copie faite
      dans l’appli. Rien n’est jamais remplacé à l’arrivée&nbsp;: un fichier qui existe déjà donne <code>nom (2).pdf</code>.</p>

    <h2>Avec un agent d’IA</h2>
    <p>Un agent qui a un shell (Claude Code, Codex, Aider…) utilise <strong>entrenous</strong> comme n’importe
      quelle commande. Il crée un groupe, te montre un QR&nbsp;code, tu le scannes avec ton téléphone&nbsp;: c’est
      la seule chose à faire toi-même. Ensuite, l’agent envoie et reçoit seul.</p>
    <div class="table" tabindex="0"><table>
      <thead><tr><th>L’agent…</th><th>Commande</th></tr></thead>
      <tbody>
        <tr><td>t’envoie un fichier qu’il a créé (APK, PDF, journal, capture)</td><td><code>entrenous send build/app.apk</code></td></tr>
        <tr><td>te prévient sur ton téléphone</td><td><code>entrenous send -m "Tests terminés : 3 échecs"</code></td></tr>
        <tr><td>te pose une question et attend ta réponse</td><td><code>entrenous ask "Déployer ? Réponds oui ou non" --timeout 30m</code></td></tr>
        <tr><td>récupère une photo que tu prends au téléphone</td><td><code>entrenous wait --type image --timeout 15m -o ./captures/</code></td></tr>
        <tr><td>donne un lien vers un rapport, pour un collègue hors du groupe</td><td><code>entrenous send rapport.pdf --share --ttl 24h</code></td></tr>
        <tr><td>demande des fichiers à quelqu’un hors du groupe, et les attend</td><td><code>entrenous request "Tes photos du chantier" --wait</code></td></tr>
      </tbody>
    </table></div>
    <p>Tu peux le retirer à tout moment depuis n’importe quel appareil&nbsp;: <strong>Réglages → Appareils → Retirer</strong>.</p>
    <p>Un assistant sans terminal, comme Claude Desktop, passe par <code>entrenous mcp</code>&nbsp;: chaque
      commande devient un outil de l’assistant, et il voit les photos que tu lui envoies du téléphone.</p>

    <h2>Dans un script</h2>
    <p>Les résultats vont sur la sortie standard, les messages sur la sortie d’erreur. <code>--json</code> donne
      un objet JSON par commande, et chaque erreur a son code de sortie (relais injoignable, délai dépassé…).
      Rien n’est interactif hors d’un terminal.</p>
    ${code('pg_dump app | gzip | entrenous send --name app.sql.gz')}

    <p><a class="more" href="/fr/docs/cli/">Toutes les commandes, les options et les codes de sortie</a></p>`,
  },
  en: {
    path: '/cli/',
    title: 'Send a file from the terminal to your phone · CLI and MCP · Entre Nous',
    description:
      'The entrenous command and its MCP server send files and text from a terminal, a script or an AI assistant (Claude, Codex…) to your phone, end-to-end encrypted. Homebrew or npm, no account.',
    crumb: 'Command line',
    h1: 'Send a file from the terminal to your phone',
    intro:
      'The <strong>entrenous</strong> command sends and receives files and text from a terminal, end-to-end encrypted like in the app. On your computer, on a server, in a script or with an AI agent.',
    body: `    ${code(`$ entrenous send report.pdf
✓ Sent to “My devices”: report.pdf (2.1 MB)
$ entrenous wait
Hello from the phone`)}

    <h2>Install</h2>
    <p>On Mac or Linux, with Homebrew:</p>
    ${code('brew install dorianbayart/tap/entrenous')}
    <p>On Windows, or anywhere else, with npm (Node.js&nbsp;22 or later). The command is a single file, with no dependencies.</p>
    ${code('npm install -g https://github.com/dorianbayart/entre-nous/releases/latest/download/entrenous-cli.tgz')}

    <h2>Join your group</h2>
    <p>On a device that is already paired, open <strong>Settings → Invite a device</strong> and copy the link
      under the QR&nbsp;code. Put it in single quotes: without them, the shell interprets the <code>#</code>.</p>
    ${code(`entrenous join '<span class="ph">invitation link</span>'`)}
    <p>Or start in the terminal: <code>entrenous create</code> creates a group, then <code>entrenous invite</code>
      shows a QR&nbsp;code to scan with your phone.</p>

    <h2>Send and receive</h2>
    ${code(`entrenous send photo.jpg notes.pdf     # files
entrenous send ~/Photos/Holidays/      # a folder, in one go
entrenous send -m "the code: 4821"     # some text
git log -5 | entrenous send            # whatever comes on standard input
entrenous list                         # the history
entrenous get                          # the latest item
entrenous wait                         # waits for the next item from another device`)}
    <p>What you send shows up right away on your phone, your Mac or your PC, just like a copy made in the
      app. Nothing is ever overwritten on arrival: a file that already exists becomes <code>name (2).pdf</code>.</p>

    <h2>With an AI agent</h2>
    <p>An agent with a shell (Claude Code, Codex, Aider…) uses <strong>entrenous</strong> like any other command.
      It creates a group and shows you a QR&nbsp;code; you scan it with your phone, which is the only thing you
      do yourself. From then on, the agent sends and receives on its own.</p>
    <div class="table" tabindex="0"><table>
      <thead><tr><th>The agent…</th><th>Command</th></tr></thead>
      <tbody>
        <tr><td>sends you a file it created (APK, PDF, log, screenshot)</td><td><code>entrenous send build/app.apk</code></td></tr>
        <tr><td>lets you know on your phone</td><td><code>entrenous send -m "Tests done: 3 failures"</code></td></tr>
        <tr><td>asks you a question and waits for your answer</td><td><code>entrenous ask "Deploy? Answer yes or no" --timeout 30m</code></td></tr>
        <tr><td>gets a photo you take with your phone</td><td><code>entrenous wait --type image --timeout 15m -o ./captures/</code></td></tr>
        <tr><td>gives a link to a report, for a colleague outside the group</td><td><code>entrenous send report.pdf --share --ttl 24h</code></td></tr>
        <tr><td>asks someone outside the group for files, and waits for them</td><td><code>entrenous request "Your photos of the site" --wait</code></td></tr>
      </tbody>
    </table></div>
    <p>You can remove it at any time from any device: <strong>Settings → Devices → Remove</strong>.</p>
    <p>An assistant without a terminal, like Claude Desktop, goes through <code>entrenous mcp</code>: each
      command becomes a tool of the assistant, and it sees the photos you send it from your phone.</p>

    <h2>In a script</h2>
    <p>Results go to standard output, messages to standard error. <code>--json</code> prints one JSON
      object per command, and each kind of error has its own exit code (relay unreachable, timeout…).
      Nothing is interactive outside a terminal.</p>
    ${code('pg_dump app | gzip | entrenous send --name app.sql.gz')}

    <p><a class="more" href="/docs/cli/">Every command, option and exit code</a></p>`,
  },
};

const selfHosting = {
  fr: {
    path: '/fr/auto-hebergement/',
    title: 'Presse-papier partagé auto-hébergé avec Docker · Entre Nous',
    description:
      'Héberge ton serveur Entre Nous en deux commandes avec Docker : un seul conteneur, tout en mémoire, rien sur disque. Chiffré de bout en bout.',
    crumb: 'Auto-hébergement',
    h1: 'Héberger ton serveur Entre&nbsp;Nous',
    intro:
      'Le serveur d’Entre&nbsp;Nous tient dans un seul conteneur Docker. Il ne voit que des données chiffrées, et si tu l’héberges toi-même, même les adresses IP et les heures d’envoi restent chez toi.',
    body: `    <h2>Ce qu’il faut</h2>
    <ul>
      <li>Une machine avec Docker&nbsp;: un petit VPS, un NAS, un Raspberry&nbsp;Pi (il tourne aussi sur ARM).</li>
      <li>Un nom de domaine et <strong>HTTPS</strong> avec un vrai certificat&nbsp;: sans lui, les téléphones n’ont
        ni caméra pour scanner le QR&nbsp;code, ni presse-papier, ni appli installable.</li>
      <li>De la mémoire&nbsp;: tout est gardé en mémoire vive. 4&nbsp;Go suffisent pour toi ou ta famille.</li>
    </ul>

    <h2>Démarrer le serveur</h2>
    <p>Deux commandes&nbsp;:</p>
    ${code(`git clone https://github.com/dorianbayart/entre-nous.git && cd entre-nous
docker compose up -d --build`)}
    <p>Pour vérifier qu’il répond&nbsp;:</p>
    ${code('curl http://127.0.0.1:8080/healthz      # → ok')}
    <p>Le conteneur est verrouillé (système de fichiers en lecture seule, aucun droit système en plus) et n’écoute
      que sur <code>127.0.0.1:8080</code>&nbsp;: il attend un proxy HTTPS devant lui.</p>

    <h2>Le proxy HTTPS</h2>
    <p>Avec Caddy, le certificat est automatique&nbsp;:</p>
    ${code(`entrenous.example.org {
    reverse_proxy 127.0.0.1:8080
}`)}
    <p>Traefik et nginx marchent aussi&nbsp;: le proxy doit transmettre le WebSocket (<code>/ws</code>) et
      l’adresse du client. Les exemples complets sont dans le guide d’hébergement.</p>

    <h2>Brancher tes appareils</h2>
    <p>Dans les applis, ouvre <strong>Réglages → Serveur</strong> et entre l’adresse de ton serveur. Ou ouvre
      l’appli web à l’adresse de ton serveur&nbsp;: elle l’utilise directement.</p>

    <h2>Ce que le serveur garde</h2>
    <p>Rien sur disque par défaut&nbsp;: ce qui est partagé attend en mémoire jusqu’à son expiration (24&nbsp;heures
      par défaut), puis s’efface. Si le conteneur s’arrête, tout disparaît.</p>

    <h2>Tes propres limites</h2>
    <p>Au départ, ton serveur a les mêmes limites que la version gratuite&nbsp;: 25&nbsp;Mo par groupe, 24&nbsp;heures,
      10&nbsp;éléments et une épingle. Change-les dans <code>docker-compose.yml</code>, par exemple&nbsp;:</p>
    ${code(`MAX_GROUP_STORAGE: "2g"   # 0 = sans limite
MAX_TTL: "30d"
MAX_ITEMS: "0"            # sans limite
MAX_PINS: "0"             # sans limite`)}
    <p>Puis relance <code>docker compose up -d</code>. La mémoire du conteneur reste la limite de l’ensemble.</p>

    <p><a class="more" href="/fr/docs/deploiement/">Le guide d’hébergement complet&nbsp;: Traefik, nginx, réglages, mise à jour</a></p>`,
  },
  en: {
    path: '/self-hosting/',
    title: 'Self-hosted shared clipboard with Docker · Entre Nous',
    description:
      'Host your own Entre Nous server in two commands with Docker: a single container, everything in memory, nothing on disk. Your devices stay end-to-end encrypted.',
    crumb: 'Self-hosting',
    h1: 'Host your own Entre&nbsp;Nous server',
    intro:
      'The Entre&nbsp;Nous server fits in a single Docker container. It only ever sees encrypted data, and if you host it yourself, even IP addresses and send times stay at home.',
    body: `    <h2>What you need</h2>
    <ul>
      <li>A machine with Docker: a small VPS, a NAS, a Raspberry&nbsp;Pi (it runs on ARM too).</li>
      <li>A domain name and <strong>HTTPS</strong> with a real certificate: without it, phones get no camera to
        scan the QR&nbsp;code, no clipboard and no installable app.</li>
      <li>Some memory: everything is kept in RAM. 4&nbsp;GB is plenty for you or your family.</li>
    </ul>

    <h2>Start the server</h2>
    <p>Two commands:</p>
    ${code(`git clone https://github.com/dorianbayart/entre-nous.git && cd entre-nous
docker compose up -d --build`)}
    <p>To check that it answers:</p>
    ${code('curl http://127.0.0.1:8080/healthz      # → ok')}
    <p>The container is locked down (read-only file system, no extra system privileges) and only listens on
      <code>127.0.0.1:8080</code>: it expects an HTTPS proxy in front of it.</p>

    <h2>The HTTPS proxy</h2>
    <p>With Caddy, the certificate is automatic:</p>
    ${code(`entrenous.example.org {
    reverse_proxy 127.0.0.1:8080
}`)}
    <p>Traefik and nginx work too: the proxy must pass on the WebSocket (<code>/ws</code>) and the client’s
      address. Full examples are in the hosting guide.</p>

    <h2>Connect your devices</h2>
    <p>In the apps, open <strong>Settings → Server</strong> and enter your server’s address. Or simply open the
      web app at your server’s address: it uses it directly.</p>

    <h2>What the server keeps</h2>
    <p>Nothing on disk by default: what is shared waits in memory until it expires (24&nbsp;hours by
      default), then it’s gone. If the container stops, everything disappears.</p>

    <h2>Your own limits</h2>
    <p>Your server starts with the same limits as the free version: 25&nbsp;MB per group, 24&nbsp;hours, 10&nbsp;items and
      one pin. Change them in <code>docker-compose.yml</code>, for example:</p>
    ${code(`MAX_GROUP_STORAGE: "2g"   # 0 = unlimited
MAX_TTL: "30d"
MAX_ITEMS: "0"            # unlimited
MAX_PINS: "0"             # unlimited`)}
    <p>Then run <code>docker compose up -d</code> again. The container’s memory remains the overall limit.</p>

    <p><a class="more" href="/docs/deployment/">The full hosting guide: Traefik, nginx, settings, updates</a></p>`,
  },
};

export const pages = [...compare, cli, selfHosting, privacy];
