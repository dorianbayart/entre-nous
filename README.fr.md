# Entre Nous
[English](README.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/public/images/hero-sombre.webp">
    <img src="web/public/images/hero.webp" width="960" alt="Entre Nous, le copier-coller en mieux : aperçus, éphémère, chiffré de bout en bout, sans compte ; Mac, Android, iPhone, Windows, Linux et CLI">
  </picture>
</p>

**Le copier-coller, en mieux.**

Un presse-papier malin, partagé, multiplateforme, chiffré de bout en bout, éphémère, sans compte,
sans trace.

Tu copies un texte sur ton ordinateur : il est déjà sur ton téléphone. Tu prends une photo : elle
t'attend sur ton Mac ou ton PC, en pleine qualité.

**Sur Mac, avec Homebrew :** `brew install dorianbayart/tap/entre-nous`

**Télécharger :** [Android](https://github.com/dorianbayart/entre-nous/releases/latest/download/Entre-Nous-android.apk) ·
[Mac](https://github.com/dorianbayart/entre-nous/releases/latest/download/Entre-Nous-mac.zip) ·
[Windows](https://github.com/dorianbayart/entre-nous/releases/latest/download/Entre-Nous-windows.exe) ·
[Linux](https://github.com/dorianbayart/entre-nous/releases/latest/download/Entre-Nous-linux.deb) ([AppImage](https://github.com/dorianbayart/entre-nous/releases/latest/download/Entre-Nous-linux.AppImage)) ·
iPhone et navigateur : [appli web](https://entrenous.0xdba.dev/app/) · [CLI](https://entrenous.0xdba.dev/fr/cli/)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/apercu-sombre.png">
    <img src="docs/images/apercu.png" width="840" alt="Entre Nous sur un Mac (barre des menus) et sur un téléphone Android : le même historique, chiffré de bout en bout">
  </picture>
</p>

- **Chiffré de bout en bout** : seuls tes appareils peuvent lire ce que tu partages.
- **Éphémère** : tout s'efface automatiquement, après la durée de ton choix.
- **Sans compte** : tes appareils s'associent en scannant un QR code.
- **En direct sur ton Wi-Fi** : sur le même réseau, ce que tu partages va directement d'un appareil
  à l'autre. Une copie chiffrée part aussi sur le serveur, pour tes appareils qui sont ailleurs.
- **Textes, photos, vidéos, fichiers**, et une note partagée en direct.
- **Envoie un dossier aussi facilement qu'un fichier.** Tu vois ce qu'il y a dedans, tu ne télécharges
  que ce que tu veux.
- **Accusés de réception** : vois d'un coup d'œil si ce que tu as envoyé est arrivé sur tes autres appareils, et s'il a été lu.
- **Partage et reçois des fichiers avec n'importe qui**, avec un simple lien (ou un QR code).
- **Retrouve un texte ou un fichier en quelques lettres.**
- **Épingle ce qui sert souvent** : il reste en haut de l'historique, sur tous tes appareils.
- **Un lien reçu s'ouvre d'un geste**, et un texte s'affiche en QR code pour un téléphone hors du groupe :
  le mot de passe du Wi-Fi pour un invité.
- **Ouvre un fichier sans l'enregistrer** : Entre Nous le télécharge le temps que tu t'en serves, puis l'efface.
- **Aperçus** : prévisualise une photo, un PDF ou un document Markdown sans le télécharger, et regarde une
  vidéo (même en Picture-in-Picture) ou écoute un fichier audio pendant son téléchargement.

Essayer : <https://entrenous.0xdba.dev/fr/>

## En action

<p align="center">
  <img src="docs/images/demo.gif" width="840" alt="Une copie sur le Mac arrive, chiffrée, sur le téléphone ; une photo partagée depuis Android arrive en même temps sur le Mac et sur un PC ; le Mac en affiche l'aperçu ; le téléphone affiche un document Markdown mis en forme ; une note partagée s'écrit en direct sur les trois appareils">
</p>

## Plateformes

| | Appli | État |
|---|---|---|
| Mac | barre des menus, partage automatique du presse-papier (Swift) | utilisée au quotidien |
| Android | appli native, « Partager → Entre Nous » (Capacitor) | utilisée au quotidien |
| iPhone, iPad | appli web à ajouter à l'écran d'accueil | fonctionne |
| Linux | zone de notification, partage automatique (Tauri) : `.deb`, `.AppImage` | **nouvelle, pas encore testée** |
| Windows | zone de notification, partage automatique (Tauri) : installeur `.exe` | **nouvelle, pas encore testée** |
| Navigateur | appli web, rien à installer | fonctionne |
| CLI | commande `entrenous`, pour les serveurs, les scripts et les agents d'IA (Node.js) | **nouveau** |

## La version gratuite, et ton propre serveur

Ces limites sont celles du serveur public, gratuit et communautaire, pas celles d'Entre Nous. Sur ton
propre serveur, c'est toi qui les fixes.

| Pour chaque groupe | Version gratuite | Ton serveur |
|---|---|---|
| Place sur le serveur | 25 Mo | à toi de choisir, ou sans limite |
| Durée de conservation | jusqu'à 24 heures | jusqu'à 30 jours |
| Historique | 10 éléments | sans limite si tu veux |
| Éléments épinglés | 1 | sans limite si tu veux |

- Avec le réglage **Réseau local uniquement**, la taille des fichiers est sans limite, même dans la version gratuite.
- **Entre Nous +**, bientôt disponible : 7 ou 30 jours de conservation, historique et épingles sans limite.
- Pour changer les limites de ton serveur : [docs/deploiement.md](docs/deploiement.md#réglages).

## Et AirDrop, KDE Connect, LocalSend ?

AirDrop et le presse-papiers universel sont faits pour les appareils Apple, à proximité. KDE Connect
et LocalSend restent sur ton réseau local. Entre Nous relie tous tes appareils, quelle que soit leur
marque, chez toi comme à distance, avec un historique commun chiffré de bout en bout.

[Le comparatif](https://entrenous.0xdba.dev/fr/comparatif/) (AirDrop, Quick Share, Lien avec Windows, KDE Connect, LocalSend,
PairDrop, Pushbullet) · [Alternative à AirDrop](https://entrenous.0xdba.dev/fr/alternative-airdrop/) ·
[Alternative à Pushbullet](https://entrenous.0xdba.dev/fr/alternative-pushbullet/)

## Documentation

Aussi sur le site : <https://entrenous.0xdba.dev/fr/docs/>.

| | |
|---|---|
| [Utiliser Entre Nous](docs/utilisation.md) | installer, associer, envoyer, recevoir, réglages |
| [Comment ça marche](docs/fonctionnement.md) | relais, mode local, association, retrait d'un appareil, protocole (schémas) |
| [Sécurité](docs/securite.md) | ce que voit le serveur, algorithmes, clés, limites connues |
| [Héberger son relais](docs/deploiement.md) | Docker, reverse proxy (Caddy, Traefik, nginx), relais à la maison |
| [En ligne de commande](docs/cli.md) | `entrenous` : installer, commandes, scripts, agents d'IA |
| [Développement](docs/developpement.md) | structure du code, compiler chaque appli, tests |
| [Conception](BRAINSTORM.md) | décisions et leur raison d'être |
| [Nouveautés](CHANGELOG.md) | ce que chaque version apporte |

## Dans un terminal

```sh
brew install dorianbayart/tap/entrenous                 # ou : npm install -g https://github.com/dorianbayart/entre-nous/releases/latest/download/entrenous-cli.tgz
entrenous join 'https://entrenous.0xdba.dev/app/#p=…'   # lien de Réglages → Inviter un appareil
entrenous send build/app.apk                            # arrive sur le téléphone
entrenous wait --timeout 10m                            # attend ce que le téléphone envoie
```

La commande `entrenous` envoie et reçoit des fichiers depuis un terminal, chiffrés de bout en bout
comme dans l'appli. Par exemple :

- un serveur t'envoie un fichier sur ton téléphone ;
- un script récupère la photo que tu viens de prendre ;
- un agent d'IA te transmet ce qu'il a produit.

Le guide complet : [docs/cli.md](docs/cli.md).

## Héberger son relais en deux commandes

```sh
git clone https://github.com/dorianbayart/entre-nous.git && cd entre-nous
docker compose up -d --build          # http://127.0.0.1:8080, à mettre derrière un proxy HTTPS
```

Détails, proxy et réglages : [docs/deploiement.md](docs/deploiement.md).

## Comment ça marche, en bref

<p align="center">
  <img src="docs/images/chiffrement.svg" width="840" alt="Le contenu est chiffré sur le Mac ; le serveur ne transporte que des données illisibles ; le téléphone le déchiffre">
</p>
<p align="center">
  <img src="docs/images/reseau.svg" width="840" alt="Sur le même Wi-Fi, le contenu passe en direct (WebRTC) ; ailleurs, par le relais, toujours chiffré">
</p>

- Échange de clés hybride post-quantique (X25519 + ML-KEM-768), XChaCha20-Poly1305, Ed25519.
- Une clé par élément, enveloppée pour chaque appareil ; pré-clés renouvelées chaque jour.
- Le groupe n'est qu'un secret de 256 bits partagé par ses appareils, transmis par QR code.

## Limites connues

- **Appli web** : son code est servi par le relais ; un relais compromis pourrait servir un code
  malveillant à l'appli web. Les applis Mac, Android, Linux et Windows embarquent leur interface.
- **iPhone** : il faut toucher « Copier » pour mettre un élément reçu dans le presse-papier, et une
  appli web n'apparaît pas dans le menu « Partager ».
- **Applis non signées** par un éditeur reconnu (Mac non notariée, APK hors Play Store, Windows
  sans certificat) : le système demande une confirmation à l'installation.
- Un envoi interrompu reprend tant que l'appli reste ouverte, pas après son redémarrage.
- Un appareil éteint au moment où un autre est retiré du groupe doit être associé de nouveau.

## Soutenir le projet

Entre Nous est gratuit, sans publicité ni traceur. Les dons paient le serveur du relais public
et financent la maintenance et les nouveautés : [Liberapay](https://liberapay.com/0xdba/donate),
[Ko-fi](https://ko-fi.com/0xdba) ou [GitHub Sponsors](https://github.com/sponsors/dorianbayart).

## Licence

[GNU AGPL v3](LICENSE) ou ultérieure. Tu peux utiliser, modifier et redistribuer Entre Nous ;
si tu fais tourner une version modifiée (un relais, par exemple) pour d'autres personnes, tu dois
leur en donner le code source.

## Contribuer

Les issues et les pull requests sont bienvenues. Pour une faille de sécurité, voir
[SECURITY.md](SECURITY.md).
