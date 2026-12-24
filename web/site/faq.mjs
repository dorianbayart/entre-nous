// The frequently asked questions (/faq/, /fr/faq/): moved from the landing page, which keeps the
// main ones. Each question is a <details>; a link to its id opens it (site.ts).

export const faq = {
  fr: {
    path: '/fr/faq/',
    title: 'Questions fréquentes sur Entre Nous',
    description: 'Confidentialité, envoi et réception, réseau, limites et partage : les réponses aux questions fréquentes sur Entre Nous.',
    h1: 'Questions fréquentes',
    intro: 'Confidentialité, envoi, réseau, limites&nbsp;: ce qu’il faut savoir avant de commencer.',
    body: `
      <h2>Confidentialité</h2>
      <details>
        <summary>Qui peut lire ce que je partage&nbsp;?</summary>
        <p>Tes appareils, et personne d’autre, pas même le serveur&nbsp;: tout est chiffré de bout en bout.
          Si tu crées un lien de partage, la personne à qui tu l’envoies peut ouvrir cet élément-là, rien d’autre.
          Le code est <a href="https://github.com/dorianbayart/entre-nous">open source</a>, tout le monde peut le vérifier.</p>
      </details>
      <details>
        <summary>Mes mots de passe copiés sont-ils partagés aussi&nbsp;?</summary>
        <p>Non. Sur ordinateur, un mot de passe copié depuis ton gestionnaire de mots de passe
          n’est jamais partagé automatiquement.</p>
        <p>Et ce que tu copies depuis Entre&nbsp;Nous n’apparaît pas dans les historiques de presse-papier.</p>
      </details>
      <details>
        <summary>Combien de temps mes données sont-elles gardées&nbsp;?</summary>
        <p>24&nbsp;heures par défaut, ou la durée que tu choisis dans les réglages du groupe. Ensuite, tout s’efface.</p>
        <p>Dans la version gratuite, tu choisis entre 10&nbsp;minutes, 1&nbsp;heure et 24&nbsp;heures, et l’historique garde
          jusqu’à 10&nbsp;éléments, plus un élément épinglé. Avec Entre&nbsp;Nous&nbsp;+, bientôt disponible, ce sera 7 ou
          30&nbsp;jours, avec un historique et des épingles sans limite. Sur <a href="/fr/auto-hebergement/">ton propre
          serveur</a>, c’est toi qui fixes ces limites.</p>
        <a class="figure" href="/images/reglages.webp"><picture><source srcset="/images/reglages-sombre.webp" media="(prefers-color-scheme: dark)"><img src="/images/reglages.webp" width="1200" height="1040" loading="lazy"
           alt="Les réglages de l’appareil et du groupe, et la liste des appareils du groupe"></picture></a>
      </details>
      <details>
        <summary>Et si je perds un appareil&nbsp;?</summary>
        <p>Retire-le depuis un autre de tes appareils&nbsp;: il perd aussitôt l’accès à tout ce que tu partages.</p>
      </details>

      <h2>Envoyer et recevoir</h2>
      <details>
        <summary>Faut-il installer quelque chose&nbsp;?</summary>
        <p>Non. <a href="/app/">L’appli web</a> fonctionne dans tout navigateur récent.
          Les applis en font plus&nbsp;: partage depuis n’importe quelle appli sur Android,
          partage automatique du presse-papier sur Mac, Windows et Linux.</p>
      </details>
      <details>
        <summary>Comment ajouter un appareil&nbsp;?</summary>
        <p>Sur un appareil déjà associé, ouvre <strong>Réglages → Inviter un appareil</strong>.
          Scanne le QR&nbsp;code avec le nouvel appareil, ou colle le lien dans <strong>Rejoindre</strong>
          (pratique sur un ordinateur sans caméra, ou à distance).
          L’invitation est valable 15&nbsp;minutes, pour un seul appareil.</p>
        <a class="figure" href="/images/association.webp"><picture><source srcset="/images/association-sombre.webp" media="(prefers-color-scheme: dark)"><img src="/images/association.webp" width="1200" height="1040" loading="lazy"
           alt="Le Mac affiche le QR code d’invitation et son lien ; le téléphone le scanne, ou colle le lien"></picture></a>
      </details>
      <details>
        <summary>Puis-je voir un fichier avant de le télécharger&nbsp;?</summary>
        <p>Oui. Tu peux prévisualiser une photo ou un PDF sans le télécharger, lire un document Markdown
          mis en forme avant de le télécharger, et regarder une vidéo (même en Picture-in-Picture) ou écouter
          un fichier audio pendant son téléchargement.</p>
        <a class="figure" href="/images/apercus.webp"><picture><source srcset="/images/apercus-sombre.webp" media="(prefers-color-scheme: dark)"><img src="/images/apercus.webp" width="1200" height="1040" loading="lazy"
           alt="Un document Markdown mis en forme sur le Mac ; une photo en aperçu sur le téléphone"></picture></a>
      </details>
      <details>
        <summary>Puis-je envoyer un dossier&nbsp;?</summary>
        <p>Oui. Glisse-le dans la fenêtre, ou choisis-le avec le bouton <strong>Dossier</strong>.
          Sur tes autres appareils, tu le parcours et tu ouvres chaque fichier sans le télécharger.
          Ensuite, tu télécharges un fichier, un sous-dossier ou le dossier entier.</p>
      </details>
      <details>
        <summary>Comment retrouver un fichier&nbsp;?</summary>
        <p>Touche la loupe et tape quelques lettres&nbsp;: les textes et les fichiers de ton historique qui
          correspondent s’affichent. Tu peux aussi filtrer par type. La recherche se fait sur ton appareil&nbsp;:
          le serveur ne voit ni ce que tu cherches, ni ce qu’il y a dans ton historique.</p>
      </details>
      <details>
        <summary>Faut-il attendre la fin d’un gros envoi&nbsp;?</summary>
        <p>Non. Tu peux télécharger un fichier pendant qu’il est encore en cours d’envoi.
          Pour le copier, il faut attendre la fin de l’envoi.</p>
        <a class="figure" href="/images/envoi-en-cours.webp"><picture><source srcset="/images/envoi-en-cours-sombre.webp" media="(prefers-color-scheme: dark)"><img src="/images/envoi-en-cours.webp" width="1200" height="800" loading="lazy"
           alt="Pendant que le téléphone envoie une vidéo, le Mac et le PC la téléchargent déjà"></picture></a>
      </details>
      <h2>Réseau, limites et partage</h2>
      <details>
        <summary>Chez moi, est-ce que ça passe par internet&nbsp;?</summary>
        <p>En partie. Sur le même Wi-Fi, ce que tu partages va directement d’un appareil à l’autre,
          à la vitesse de ton Wi-Fi. Une copie chiffrée part aussi sur le serveur, pour tes appareils éteints ou ailleurs.</p>
        <p>En 4G ou sur un autre réseau, tout passe par le serveur, toujours chiffré.
          Avec <strong>Réseau local uniquement</strong>, tes fichiers et tes textes restent sur ton réseau.
          Le serveur reçoit seulement une annonce chiffrée, et la note partagée.</p>
        <a class="figure" href="/images/reseau.svg"><img src="/images/reseau.svg" width="960" height="400" loading="lazy"
           alt="Sur le même Wi-Fi, le contenu passe en direct, en plus d’une copie chiffrée sur le serveur ; hors du réseau local, tout passe par le serveur, toujours chiffré"></a>
      </details>
      <details>
        <summary>Mon téléphone était éteint&nbsp;: est-ce que je reçois quand même&nbsp;?</summary>
        <p>Oui. Ce que tu partages attend sur le serveur jusqu’à son expiration, et ton téléphone
          le reçoit dès qu’il se reconnecte. Le serveur ne garde rien sur disque&nbsp;: s’il redémarre,
          tout est effacé.</p>
      </details>
      <details>
        <summary>Y a-t-il une limite de taille&nbsp;?</summary>
        <p>Elle dépend du serveur. Dans la version gratuite, chaque groupe a 25&nbsp;Mo en tout sur le serveur public&nbsp;;
          la place prise est indiquée dans les Réglages. Sur <a href="/fr/auto-hebergement/">ton propre serveur</a>,
          c’est toi qui choisis.</p>
        <p>Avec <strong>Réseau local uniquement</strong>, les fichiers vont d’un appareil à l’autre, sans limite de taille.</p>
        <p>Sur ordinateur, le partage automatique s’arrête à 1&nbsp;Mo par défaut (jusqu’à 100&nbsp;Mo dans les réglages du groupe)&nbsp;; au-delà, envoie le
          fichier avec le bouton <strong>Fichier</strong>.</p>
      </details>
      <details>
        <summary>Puis-je partager avec ma famille ou des collègues&nbsp;?</summary>
        <p>Oui. Crée un groupe pour chacun (famille, travail…) et invites-y leurs appareils.
          Ce que tu partages dans un groupe n’apparaît pas dans les autres.</p>
      </details>`,
  },
  en: {
    path: '/faq/',
    title: 'Entre Nous: frequently asked questions',
    description: 'Privacy, sending and receiving, network, limits and sharing: answers to the frequent questions about Entre Nous.',
    h1: 'Frequently asked questions',
    intro: 'Privacy, sending, network, limits: what to know before you start.',
    body: `
      <h2>Privacy</h2>
      <details>
        <summary>Who can read what I share?</summary>
        <p>Your devices, and no one else, not even the server: everything is end-to-end encrypted.
          If you create a share link, whoever you send it to can open that item, and nothing else.
          The code is <a href="https://github.com/dorianbayart/entre-nous">open source</a>, anyone can check it.</p>
      </details>
      <details>
        <summary>Are the passwords I copy shared too?</summary>
        <p>No. On a computer, a password copied from your password manager
          is never shared automatically.</p>
        <p>And what you copy from Entre&nbsp;Nous doesn’t show up in clipboard history tools.</p>
      </details>
      <details>
        <summary>How long is my data kept?</summary>
        <p>24&nbsp;hours by default, or the time you choose in the group’s settings. After that, everything is deleted.</p>
        <p>In the free version, you choose between 10&nbsp;minutes, 1&nbsp;hour and 24&nbsp;hours, and the history keeps
          up to 10&nbsp;items, plus a pinned one. With Entre&nbsp;Nous&nbsp;+, coming soon, it will be 7 or 30&nbsp;days, with no
          limit on the history or on pins. On <a href="/self-hosting/">your own server</a>, you set these limits.</p>
        <a class="figure" href="/images/reglages-en.webp"><picture><source srcset="/images/reglages-sombre-en.webp" media="(prefers-color-scheme: dark)"><img src="/images/reglages-en.webp" width="1200" height="1040" loading="lazy"
           alt="The device and group settings, and the list of the group’s devices"></picture></a>
      </details>
      <details>
        <summary>What if I lose a device?</summary>
        <p>Remove it from another of your devices: it immediately loses access to everything you share.</p>
      </details>

      <h2>Sending and receiving</h2>
      <details>
        <summary>Do I need to install anything?</summary>
        <p>No. <a href="/app/">The web app</a> works in any recent browser.
          The apps do more: share from any app on Android,
          automatic clipboard sharing on Mac, Windows and Linux.</p>
      </details>
      <details>
        <summary>How do I add a device?</summary>
        <p>On a device that is already paired, open <strong>Settings → Invite a device</strong>.
          Scan the QR&nbsp;code with the new device, or paste the link into <strong>Join</strong>
          (handy on a computer without a camera, or remotely).
          The invitation is valid for 15&nbsp;minutes, for a single device.</p>
        <a class="figure" href="/images/association-en.webp"><picture><source srcset="/images/association-sombre-en.webp" media="(prefers-color-scheme: dark)"><img src="/images/association-en.webp" width="1200" height="1040" loading="lazy"
           alt="The Mac shows the invitation QR code and its link; the phone scans it, or pastes the link"></picture></a>
      </details>
      <details>
        <summary>Can I see a file before downloading it?</summary>
        <p>Yes. You can preview a photo or a PDF without downloading it, read a formatted Markdown
          document before downloading it, and watch a video (even in Picture-in-Picture) or listen to an audio
          file while it downloads.</p>
        <a class="figure" href="/images/apercus-en.webp"><picture><source srcset="/images/apercus-sombre-en.webp" media="(prefers-color-scheme: dark)"><img src="/images/apercus-en.webp" width="1200" height="1040" loading="lazy"
           alt="A formatted Markdown document on the Mac; a photo preview on the phone"></picture></a>
      </details>
      <details>
        <summary>Can I send a folder?</summary>
        <p>Yes. Drag it into the window, or pick it with the <strong>Folder</strong> button.
          On your other devices, browse it and open any file without downloading it.
          Then download one file, one subfolder or the whole folder.</p>
      </details>
      <details>
        <summary>How do I find a file?</summary>
        <p>Tap the search icon and type a few letters: the matching text and files in your history
          show up. You can also filter by type. Search happens on your device: the server sees
          neither what you look for nor what is in your history.</p>
      </details>
      <details>
        <summary>Do I have to wait for a large upload to finish?</summary>
        <p>No. You can download a file while it is still being uploaded.
          To copy it, you have to wait for the upload to finish.</p>
        <a class="figure" href="/images/envoi-en-cours-en.webp"><picture><source srcset="/images/envoi-en-cours-sombre-en.webp" media="(prefers-color-scheme: dark)"><img src="/images/envoi-en-cours-en.webp" width="1200" height="800" loading="lazy"
           alt="While the phone uploads a video, the Mac and the PC are already downloading it"></picture></a>
      </details>
      <h2>Network, limits and sharing</h2>
      <details>
        <summary>At home, does it go through the internet?</summary>
        <p>Partly. On the same Wi-Fi, what you share goes straight from one device to the other,
          at the speed of your Wi-Fi. An encrypted copy also goes to the server, for your devices that are off or elsewhere.</p>
        <p>On 4G or on another network, everything goes through the server, still encrypted.
          With <strong>Local network only</strong>, your files and texts stay on your network.
          The server only gets an encrypted announcement, and the shared note.</p>
        <a class="figure" href="/images/reseau-en.svg"><img src="/images/reseau-en.svg" width="960" height="400" loading="lazy"
           alt="On the same Wi-Fi, the content goes direct, on top of an encrypted copy on the server; outside the local network, everything goes through the server, still encrypted"></a>
      </details>
      <details>
        <summary>My phone was off: do I still get what was shared?</summary>
        <p>Yes. What you share waits on the server until it expires, and your phone
          gets it as soon as it reconnects. The server keeps nothing on disk: if it restarts,
          everything is deleted.</p>
      </details>
      <details>
        <summary>Is there a size limit?</summary>
        <p>It depends on the server. In the free version, each group has 25&nbsp;MB in all on the public server;
          Settings show how much is taken. On <a href="/self-hosting/">your own server</a>, you choose.</p>
        <p>With <strong>Local network only</strong>, files go from one device to the other, with no size limit.</p>
        <p>On a computer, automatic sharing stops at 1&nbsp;MB by default (up to 100&nbsp;MB in the group’s settings); above that, send the
          file with the <strong>File</strong> button.</p>
      </details>
      <details>
        <summary>Can I share with my family or colleagues?</summary>
        <p>Yes. Create a group for each (family, work…) and invite their devices to it.
          What you share in one group doesn’t show up in the others.</p>
      </details>`,
  },
};
