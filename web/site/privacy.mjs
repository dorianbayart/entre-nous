// The privacy policy (/privacy/, /fr/confidentialite/): what the apps, the site and the public
// server do with data. Its address is given to the stores (winget's PrivacyUrl): keep it. Every
// statement must match the code and the public server: change the page with them, and its date.
const ISSUES = 'https://github.com/dorianbayart/entre-nous/issues';
const HISTORY = 'https://github.com/dorianbayart/entre-nous/commits/master/web/site/privacy.mjs';
const CROWDSEC = 'https://www.crowdsec.net/privacy-policy';
const GITHUB = 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement';
const LIBERAPAY = 'https://liberapay.com/about/privacy';

const table = (heads, rows) => `<div class="table" tabindex="0"><table>
      <thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
      <tbody>
${rows.map(([what, time]) => `        <tr><th scope="row">${what}</th><td>${time}</td></tr>`).join('\n')}
      </tbody>
    </table></div>`;

export const privacy = {
  plain: true, // no "Try Entre Nous" box
  fr: {
    path: '/fr/confidentialite/',
    title: 'Politique de confidentialité d’Entre Nous',
    description: 'Ce que voit le serveur d’Entre Nous, combien de temps il garde ce que tu partages, et comment effacer tes données.',
    crumb: 'Confidentialité',
    h1: 'Politique de confidentialité',
    intro: 'Ce que voit le serveur, combien de temps il garde ce que tu partages, et comment effacer tes données.',
    body: `    <ul>
      <li><strong>Aucun compte.</strong> Entre&nbsp;Nous ne te demande ni nom, ni e-mail, ni numéro de téléphone.</li>
      <li><strong>Tout est chiffré de bout en bout.</strong> Seuls les appareils de ton groupe peuvent lire ce que tu partages, pas le
        serveur. Si tu crées un lien de partage, il donne accès à cet élément-là, et à rien d’autre.</li>
      <li><strong>Tout s’efface automatiquement.</strong> Dans la version gratuite, un élément reste 24&nbsp;heures au maximum. Avec
        Entre&nbsp;Nous&nbsp;+, bientôt disponible, tu pourras le garder jusqu’à 30&nbsp;jours.</li>
      <li><strong>Aucune publicité, aucun traceur, aucune statistique d’utilisation.</strong></li>
    </ul>

    <h2>Ce que voit le serveur</h2>
    <p>Le serveur reçoit tes textes, tes fichiers et leurs aperçus sous forme chiffrée. Il ne peut pas les lire, et il ne connaît ni
      le nom des fichiers, ni celui du groupe, ni celui des appareils.</p>
    <p>Pour fonctionner, il voit&nbsp;:</p>
    <ul>
      <li>ton adresse IP, pour éviter les abus&nbsp;: il l’oublie quand tu te déconnectes&nbsp;;</li>
      <li>l’heure, le nombre et la taille approximative de tes envois&nbsp;;</li>
      <li>quels appareils du groupe sont connectés, sous un identifiant technique&nbsp;;</li>
      <li>quand un élément est reçu ou épinglé, et quand un lien est ouvert.</li>
    </ul>
    <p>Sur le même Wi-Fi, tes fichiers vont directement d’un appareil à l’autre. Une copie chiffrée est aussi envoyée au serveur, pour
      tes appareils éteints ou absents. Avec <strong>Réseau local uniquement</strong>, le serveur ne reçoit aucun contenu, seulement une
      annonce chiffrée. Seule exception&nbsp;: la note partagée, qui passe toujours par le serveur, chiffrée elle aussi.</p>
    <p><a href="/fr/docs/securite/">Comment fonctionne le chiffrement</a></p>

    <h2>Combien de temps</h2>
    <p>Sur le serveur public, avec la version gratuite&nbsp;:</p>
    ${table(['Données', 'Durée'], [
      ['Un élément partagé', '10&nbsp;minutes, 1&nbsp;heure ou 24&nbsp;heures, selon les réglages du groupe.'],
      ['Un lien de partage', '24&nbsp;heures au maximum. Le lien fonctionne même si tu supprimes l’élément du groupe. Tu peux aussi supprimer le lien.'],
      ['Une demande de fichiers', '24&nbsp;heures au maximum, plus une journée pour terminer les envois en cours.'],
      ['Les informations du groupe, chiffrées', 'Tant que le groupe est utilisé. Elles sont effacées quand il est dissous, ou après 30&nbsp;jours sans connexion.'],
      ['L’identifiant d’un groupe dissous', '30&nbsp;jours, pour prévenir les appareils qui étaient éteints.'],
    ])}
    <p>Un élément supprimé ou expiré disparaît de l’historique de tous les appareils. Sa copie chiffrée peut rester un peu plus longtemps
      sur le serveur avant d’être effacée.</p>

    <h2>Les journaux</h2>
    <p>Entre&nbsp;Nous n’enregistre aucun journal de ton activité.</p>
    <p>La machine qui héberge le serveur public enregistre seulement les erreurs, par exemple une page introuvable. Elle note alors
      l’adresse IP, l’heure, la page demandée, le navigateur et le code d’erreur. La partie secrète d’un lien n’y figure jamais, car
      elle n’est pas envoyée au serveur.</p>
    <p>Ces journaux servent à corriger les problèmes et à protéger le serveur. Ils sont effacés au bout d’un mois environ.</p>

    <h2>Sur tes appareils</h2>
    <ul>
      <li><strong>L’appli</strong> enregistre ses clés de chiffrement, tes groupes et leurs appareils, tes réglages et la liste de tes liens de partage.</li>
      <li><strong>Les fichiers reçus</strong> sont parfois gardés en copie temporaire. Sur ordinateur, cette copie est effacée quand l’élément
        expire ou au prochain lancement de l’appli. Sur Android, elle est effacée au premier lancement après 8&nbsp;jours.</li>
      <li><strong>Le presse-papier</strong> est envoyé automatiquement à ton groupe sur Mac, Windows et Linux, sauf ce que ton gestionnaire
        de mots de passe signale comme confidentiel. Tu peux désactiver cet envoi ou mettre l’appli en pause.</li>
      <li><strong>L’appareil photo</strong> sert uniquement à scanner le QR&nbsp;code d’une invitation. L’image ne quitte pas ton appareil.</li>
      <li><strong>Le navigateur</strong> garde un seul cookie, pendant un an, si tu choisis la langue du site. Si tu réponds à une demande
        de fichiers, il retient aussi le prénom que tu as écrit.</li>
    </ul>

    <h2>Les autres services</h2>
    <ul>
      <li><strong>CrowdSec</strong> protège le serveur public. Il analyse les journaux d’erreurs, bloque les adresses IP malveillantes et
        les signale à son réseau, avec l’heure et le type d’attaque (<a href="${CROWDSEC}">confidentialité de CrowdSec</a>).</li>
      <li><strong>GitHub</strong> héberge les applis à télécharger (<a href="${GITHUB}">confidentialité de GitHub</a>).</li>
      <li><strong>Liberapay</strong> reçoit les dons (<a href="${LIBERAPAY}">confidentialité de Liberapay</a>).</li>
    </ul>

    <h2>Effacer tes données</h2>
    <ul>
      <li><strong>Supprimer</strong> efface un élément pour tout le groupe. <strong>Tout supprimer</strong> efface l’historique et la note.</li>
      <li><strong>Quitter</strong> retire ton appareil du groupe. Les autres gardent l’historique. S’il ne reste qu’un seul appareil, le
        groupe est dissous et ses données sont effacées du serveur.</li>
      <li><strong>Tout effacer sur cet appareil</strong> quitte tous tes groupes et supprime les clés de l’appareil.</li>
    </ul>
    <p>Les fichiers que tu as enregistrés restent sur tes appareils.</p>

    <h2>Responsable et contact</h2>
    <p>Dorian Bayart développe Entre&nbsp;Nous et gère le serveur public, <code>entrenous.0xdba.dev</code>, hébergé en France. Si tu utilises un
      autre serveur, adresse-toi à la personne qui le gère.</p>
    <p>Une question&nbsp;? <a href="${ISSUES}">Ouvre une issue sur GitHub</a>. Elle est publique&nbsp;: n’y écris rien de personnel.</p>
    <p>Le RGPD te donne le droit d’accéder à tes données, de les corriger, de les effacer et de t’opposer à leur utilisation. Sans compte,
      Entre&nbsp;Nous ne peut pas savoir lesquelles sont à toi&nbsp;: tu peux les effacer toi-même depuis l’appli. Si tu penses que tes droits
      ne sont pas respectés, tu peux saisir la <a href="https://www.cnil.fr/fr/plaintes">CNIL</a>.</p>

    <p class="note">Mise à jour le 31&nbsp;décembre 2026. <a href="${HISTORY}">Voir les modifications</a></p>`,
  },
  en: {
    path: '/privacy/',
    title: 'Entre Nous privacy policy',
    description: 'What the Entre Nous server sees, how long it keeps what you share, and how to delete your data.',
    crumb: 'Privacy',
    h1: 'Privacy policy',
    intro: 'What the server sees, how long it keeps what you share, and how to delete your data.',
    body: `    <ul>
      <li><strong>No account.</strong> Entre&nbsp;Nous never asks for your name, email or phone number.</li>
      <li><strong>Everything is end-to-end encrypted.</strong> Only the devices in your group can read what you share, not the server.
        If you create a share link, it gives access to that item and nothing else.</li>
      <li><strong>Everything is deleted automatically.</strong> In the free version, an item stays for 24&nbsp;hours at most. With
        Entre&nbsp;Nous&nbsp;+, coming soon, you will be able to keep it for up to 30&nbsp;days.</li>
      <li><strong>No ads, no trackers, no usage statistics.</strong></li>
    </ul>

    <h2>What the server sees</h2>
    <p>The server receives your texts, your files and their previews in encrypted form. It cannot read them, and it doesn’t know the names of
      the files, the group or the devices.</p>
    <p>To work, it sees:</p>
    <ul>
      <li>your IP address, to prevent abuse: it forgets it when you disconnect;</li>
      <li>the time, number and approximate size of the items you send;</li>
      <li>which devices in the group are connected, under a technical identifier;</li>
      <li>when an item is received or pinned, and when a link is opened.</li>
    </ul>
    <p>On the same Wi-Fi, your files go straight from one device to the other. An encrypted copy is also sent to the server, for your devices
      that are off or elsewhere. With <strong>Local network only</strong>, the server receives no content, only an encrypted announcement. The
      one exception is the shared note, which always goes through the server, encrypted too.</p>
    <p><a href="/docs/security/">How the encryption works</a></p>

    <h2>How long</h2>
    <p>On the public server, with the free version:</p>
    ${table(['Data', 'How long'], [
      ['A shared item', '10&nbsp;minutes, 1&nbsp;hour or 24&nbsp;hours, depending on the group’s settings.'],
      ['A share link', '24&nbsp;hours at most. The link works even if you delete the item from the group. You can delete the link too.'],
      ['A file request', '24&nbsp;hours at most, plus one day to finish the uploads under way.'],
      ['The group’s information, encrypted', 'As long as the group is used. It is deleted when the group is dissolved, or after 30&nbsp;days without a connection.'],
      ['The identifier of a dissolved group', '30&nbsp;days, to tell the devices that were off.'],
    ])}
    <p>An item that is deleted or has expired disappears from the history on every device. Its encrypted copy may stay on the server a little
      longer before it is deleted.</p>

    <h2>Logs</h2>
    <p>Entre&nbsp;Nous keeps no log of your activity.</p>
    <p>The machine that hosts the public server only records errors, such as a page that does not exist. It then notes the IP address, the
      time, the page requested, the browser and the error code. The secret part of a link is never in there, because it is not sent to
      the server.</p>
    <p>These logs are used to fix problems and to protect the server. They are deleted after about a month.</p>

    <h2>On your devices</h2>
    <ul>
      <li><strong>The app</strong> saves its encryption keys, your groups and their devices, your settings and the list of your share links.</li>
      <li><strong>Received files</strong> are sometimes kept as a temporary copy. On a computer, it is deleted when the item expires or the next time the
        app starts. On Android, it is deleted the first time the app starts after 8&nbsp;days.</li>
      <li><strong>The clipboard</strong> is sent to your group automatically on Mac, Windows and Linux, except what your password manager marks as
        confidential. You can turn this off or pause the app.</li>
      <li><strong>The camera</strong> is only used to scan an invitation’s QR&nbsp;code. The picture never leaves your device.</li>
      <li><strong>The browser</strong> keeps a single cookie, for a year, if you choose the site’s language. If you answer a file request, it also
        remembers the name you typed.</li>
    </ul>

    <h2>Other services</h2>
    <ul>
      <li><strong>CrowdSec</strong> protects the public server. It analyses the error logs, blocks malicious IP addresses and reports them to its
        network, with the time and the type of attack (<a href="${CROWDSEC}">CrowdSec’s privacy policy</a>).</li>
      <li><strong>GitHub</strong> hosts the apps to download (<a href="${GITHUB}">GitHub’s privacy statement</a>).</li>
      <li><strong>Liberapay</strong> receives the donations (<a href="${LIBERAPAY}">Liberapay’s privacy policy</a>).</li>
    </ul>

    <h2>Deleting your data</h2>
    <ul>
      <li><strong>Delete</strong> removes an item for the whole group. <strong>Delete all</strong> removes the history and the note.</li>
      <li><strong>Leave</strong> takes your device out of the group. The others keep the history. If only one device is left, the group is
        dissolved and its data is deleted from the server.</li>
      <li><strong>Erase everything on this device</strong> leaves all your groups and deletes the device’s keys.</li>
    </ul>
    <p>Files you saved stay on your devices.</p>

    <h2>Who to contact</h2>
    <p>Dorian Bayart develops Entre&nbsp;Nous and runs the public server, <code>entrenous.0xdba.dev</code>, hosted in France. If you use another
      server, contact the person who runs it.</p>
    <p>A question? <a href="${ISSUES}">Open an issue on GitHub</a>. It is public: don’t write anything personal in it.</p>
    <p>The GDPR gives you the right to access your data, correct it, delete it and object to its use. Without an account, Entre&nbsp;Nous cannot
      tell which data is yours: you can delete it yourself from the app. If you think your rights are not respected, you can complain to your
      data protection authority (in France, the <a href="https://www.cnil.fr/fr/plaintes">CNIL</a>).</p>

    <p class="note">Updated on 31&nbsp;December 2026. <a href="${HISTORY}">See the changes</a></p>`,
  },
};
