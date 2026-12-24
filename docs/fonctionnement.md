# Comment ça marche
[English](en/how-it-works.md)

Entre Nous relie les appareils d'une même personne : ce qui est copié sur l'un se colle sur
l'autre. Tout est chiffré sur l'appareil qui envoie et déchiffré sur celui qui reçoit ;
entre les deux, un **serveur relais** transmet des données qu'il ne peut pas lire, ou bien les
appareils s'échangent le contenu **en direct** quand ils sont sur le même réseau.

- [Ce qui compose Entre Nous](#ce-qui-compose-entre-nous)
- [Envoi par le serveur relais](#envoi-par-le-serveur-relais)
- [Mode local : en direct sur le même réseau](#mode-local--en-direct-sur-le-même-réseau)
- [Associer un appareil](#associer-un-appareil)
- [Retirer un appareil](#retirer-un-appareil)
- [Historique, expiration, note](#historique-expiration-note)
- [Protocole du relais](#protocole-du-relais)

La sécurité (algorithmes, clés, ce que voit le serveur) est détaillée dans [la page Sécurité](securite.md).

## Ce qui compose Entre Nous

```mermaid
flowchart LR
  subgraph Appareils["Tes appareils (un groupe)"]
    Mac["Appli Mac<br/>Swift + WKWebView"]
    Android["Appli Android<br/>Capacitor"]
    Desk["Appli Linux / Windows<br/>Tauri"]
    PWA["Appli web (PWA)<br/>iPhone, navigateurs"]
  end
  subgraph Serveur["Serveur relais (un conteneur Docker)"]
    Proxy["Reverse proxy TLS<br/>(Traefik, Caddy, nginx)"]
    Node["Node.js<br/>HTTP + WebSocket /ws"]
    Redis[("Redis<br/>en RAM")]
    Proxy --> Node --> Redis
  end
  Mac <-- "WebSocket chiffré (TLS)<br/>contenus déjà chiffrés" --> Proxy
  Android <--> Proxy
  Desk <--> Proxy
  PWA <--> Proxy
  Mac <-. "WebRTC direct<br/>(même réseau)" .-> Android
```

- **Un seul cœur** (`web/src/core/`, TypeScript, sans DOM) : cryptographie, protocole, groupes,
  transferts. Il tourne dans le navigateur, dans les applis (qui embarquent la même interface)
  et dans Node pour les tests.
- **Les applis natives** ajoutent ce qu'un navigateur ne sait pas faire :

  | | Stockage des clés | Presse-papier | En plus |
  |---|---|---|---|
  | Mac | Trousseau (une seule entrée) | surveillé, écrit sans toucher | icône de barre des menus, glisser-déposer sur l'icône, notifications |
  | Linux, Windows | fichier chiffré, clé dans le trousseau du système | surveillé, écrit sans toucher | icône dans la zone de notification, notifications |
  | Android | chiffré par une clé du Keystore | écrit sans toucher | « Partager → Entre Nous », liens d'invitation |
  | Appli web | IndexedDB du navigateur | bouton « Envoyer le presse-papier », Ctrl+V | rien à installer |

- **Le relais** est volontairement simple : il range des blocs chiffrés en mémoire, prévient les
  appareils connectés, et efface tout à l'expiration. Il sert aussi la page d'accueil, l'appli
  web et les applis à télécharger.

## Envoi par le serveur relais

C'est le chemin par défaut : il marche partout (4G, Wi-Fi d'hôtel, réseau d'entreprise), sans
ouvrir de port sur la box, et l'appareil qui reçoit peut être éteint au moment de l'envoi.

```mermaid
sequenceDiagram
  autonumber
  participant M as Mac (envoie)
  participant R as Serveur relais
  participant P as Téléphone (reçoit)
  Note over M: Cmd+C : le Mac lit le presse-papier
  Note over M: clé aléatoire pour l'élément<br/>contenu découpé en blocs de 1 Mio, chacun chiffré<br/>clé enveloppée pour chaque appareil du groupe
  M->>R: item.create (annonce signée, en-tête chiffré, enveloppes)
  R-->>P: évènement « item » (l'élément apparaît, avec sa progression)
  loop chaque bloc
    M->>R: bloc chiffré (seconde connexion, réservée aux fichiers)
    R-->>P: évènement « progress »
  end
  M->>R: item.commit (envoi terminé)
  P->>R: chunk.get (au moment de copier, ou tout de suite sur Mac et Android)
  R->>P: blocs chiffrés
  Note over P: ouvre son enveloppe, déchiffre les blocs<br/>et écrit le presse-papier
```

- **Un élément** = une annonce signée par l'expéditeur, un en-tête chiffré (type, nom, taille,
  texte court, et l'aperçu : miniature, dimensions, durée d'une vidéo ou d'un fichier audio, première page et nombre de pages d'un PDF, début d'un texte), une
  enveloppe par appareil et les blocs du contenu.
- **Aperçus** : les blocs se lisent dans n'importe quel ordre. Une vidéo ou un fichier audio se lit
  donc pendant qu'il arrive : l'appareil ne déchiffre que les blocs dont le lecteur a besoin (l'index d'un MP4,
  souvent à la fin, puis la suite), en garde quelques-uns en mémoire et prend les suivants
  d'avance ; avancer dans la lecture saute directement au bon bloc (pour un MP3, d'après sa table des
  matières ou son débit ; pour un Opus ou un FLAC, d'après la position inscrite
  dans le fichier). Un PDF lit sa table (souvent à la fin du
  fichier), puis les blocs des pages affichées. Un texte n'en lit que le premier.
- **Pendant l'envoi**, l'élément est déjà visible partout, et la progression de l'envoi s'affiche
  au-dessus de l'historique ; un appareil peut lancer le téléchargement avant la fin, il suit
  l'envoi (sa progression s'affiche dans l'élément). La copie, elle, attend la fin de l'envoi.
- **Coupure** (veille, réseau) : l'envoi reprend avec les blocs manquants dès le retour de la
  connexion, tant que l'appli reste ouverte et que l'élément n'a pas expiré.
- **Appareil absent** : l'élément l'attend sur le relais jusqu'à son expiration (24 h par
  défaut) ; il le voit en ouvrant l'appli. C'est vrai aussi du presse-papier partagé
  automatiquement : chaque copie est envoyée tout de suite, même si aucun autre appareil n'est
  connecté.

## Mode local : en direct sur le même réseau

Quand deux appareils du groupe sont sur le même réseau, le contenu passe **directement de l'un à
l'autre**, en WebRTC. Il n'y a rien à régler. L'expéditeur envoie **en même temps** les blocs chiffrés
au relais, pour les appareils absents ou sur un autre réseau : le direct accélère la réception, il
n'évite pas la copie sur le relais.

![Sur le même Wi-Fi, le contenu passe en direct ; ailleurs, par le relais, toujours chiffré](images/reseau.svg)

```mermaid
sequenceDiagram
  autonumber
  participant P as Téléphone
  participant R as Serveur relais
  participant M as Mac
  Note over P,M: même Wi-Fi
  M->>R: item.create (l'annonce passe toujours par le relais)
  R-->>P: évènement « item »
  Note over P: prépare tout de suite une liaison directe
  P->>R: signal (offre WebRTC, chiffrée avec la clé du groupe)
  R-->>M: signal
  M->>R: signal (réponse + adresses locales)
  R-->>P: signal
  P-)M: canal de données WebRTC (adresses locales uniquement)
  P->>M: demande du bloc n
  M->>P: bloc n (le même bloc chiffré que sur le relais)
  Note over P: même déchiffrement que par le relais
```

- **Aucun serveur STUN ni TURN** : seules les adresses du réseau local sont échangées, la liaison
  ne peut donc se faire qu'en local, jamais par un tiers ni à travers internet.
- **Le relais met les appareils en relation** : il transmet les messages qui leur permettent de se trouver
  (chiffrés, sans les stocker) et garde l'historique et l'état du groupe. Il reste nécessaire
  même en mode local, au moins pour les annonces.
- **Ce qui passe sur la liaison** : exactement les mêmes blocs chiffrés que sur le relais, servis
  par l'appareil qui a envoyé l'élément (il les garde en mémoire tant qu'il est ouvert).
- **Si la liaison échoue** (autre réseau, Wi-Fi invité qui isole les appareils, pare-feu), le
  relais prend la suite sans message. Un téléchargement commence par le relais et bascule en direct
  dès que la liaison est prête.
- **Débit** : jusqu'à 20–30 Mo/s entre deux ordinateurs, 7–10 Mo/s d'un téléphone en Wi-Fi vers
  un Mac (mesures de novembre 2026), contre le débit montant de la box par le relais.

### Réseau local uniquement

Un réglage du groupe pour que **le contenu ne sorte pas du réseau local**, textes compris. L'annonce
chiffrée (nom, type, taille) et la note partagée passent quand même par le relais :

```mermaid
flowchart LR
  M["Mac<br/>(garde le contenu)"] -- "annonce chiffrée seule<br/>(ni contenu ni miniature)" --> R["Serveur relais"]
  R -- annonce --> P["Téléphone, même réseau"]
  R -- annonce --> T["Tablette, ailleurs"]
  M == "contenu en direct (WebRTC)" ==> P
  T -. "« Disponible seulement quand « Mac » est connecté »" .- T
```

- Le relais ne reçoit **aucun bloc** du contenu : seulement l'annonce chiffrée.
- Un élément n'est disponible que tant que son expéditeur est ouvert sur le même réseau ; ailleurs,
  il est affiché comme indisponible, sans boutons.
- Une fois le réglage désactivé, l'expéditeur peut envoyer un élément local au serveur, à la main,
  avec « Envoyer au serveur ». Ce n'est jamais automatique : certains contenus ne doivent pas sortir.

## Associer un appareil

```mermaid
sequenceDiagram
  autonumber
  participant A as Appareil du groupe
  participant R as Serveur relais
  participant B as Nouvel appareil
  Note over A: « Inviter un appareil » :<br/>secret d'invitation aléatoire (256 bits)
  A->>A: QR code https://relais/app/#p=secret
  Note over B: scanne le QR code<br/>(le fragment #p=… n'est jamais envoyé au serveur)
  A->>R: pair.join (canal dérivé du secret)
  B->>R: pair.join (même canal)
  B->>R: pair.send (sa fiche : nom, clé publique,<br/>chiffrée avec une clé dérivée du secret)
  R-->>A: transmis
  A->>R: pair.send (secret et état du groupe, chiffrés de même)
  R-->>B: transmis
  Note over A,B: B est membre : il publie sa pré-clé<br/>et rejoint la salle du groupe
```

- L'invitation vaut **15 minutes, pour un seul appareil**. N'importe quel membre peut inviter.
- Aucun compte : un groupe n'est qu'un secret partagé par ses appareils. Un appareil peut être
  dans plusieurs groupes indépendants.
- Sur iPhone, une invitation ouverte dans Safari propose d'abord d'installer l'appli web sur l'écran
  d'accueil (son stockage est séparé de celui de Safari : on scanne alors depuis l'appli), ou de
  continuer dans Safari sans l'installer.

## Retirer un appareil

```mermaid
sequenceDiagram
  autonumber
  participant A as Appareil qui retire
  participant R as Serveur relais
  participant B as Appareils restants
  participant X as Appareil retiré
  Note over A: nouveau secret de groupe
  A->>R: items.move (l'historique va dans la nouvelle salle)
  A->>R: élément « rotation » (nouveau secret, enveloppé<br/>pour les seuls appareils restants)
  R-->>B: rotation
  Note over B: passent à la nouvelle salle, gardent l'historique
  A->>R: room.purge (l'ancienne salle ne garde que la rotation)
  X->>R: se reconnecte à l'ancienne salle
  Note over X: ne peut pas ouvrir la rotation :<br/>s'efface lui-même du groupe
```

- Les appareils restants **gardent l'historique** ; l'appareil retiré ne peut plus rien lire de ce
  qui est envoyé ensuite, ni de l'historique (déplacé hors de sa portée).
- Un groupe réduit à un seul appareil est dissous.
- Un appareil resté éteint pendant une rotation ne reçoit pas le nouveau secret : il faut l'associer
  de nouveau.

## Historique, expiration, note

- **Historique partagé** : chaque élément reste disponible sur tous les appareils jusqu'à son
  expiration ; n'importe quel appareil peut le copier, l'enregistrer ou le supprimer pour tous.
- **Réglages du groupe** (modifiables par n'importe quel membre) : durée de conservation (10 min,
  1 h, 24 h par défaut, 7 ou 30 jours, plafonnée par le serveur), taille de l'historique (1, 10 par
  défaut ou illimitée, plafonnée par le serveur), taille maximale du partage automatique, réseau local uniquement.
- **Expiration** : le relais efface un élément à l'heure dite ; il quitte l'historique local à la
  seconde. Les fichiers reçus par les applis de bureau sont effacés au même moment.
- **Note en direct** : un champ texte synchronisé à chaque frappe, chiffré comme le reste.
  « Envoyer » en fait un élément de l'historique, la note restant en place.
- **Accusés de réception** : quand un élément est arrivé entier sur un appareil, puis quand la
  personne l'ouvre, le copie ou l'enregistre, cet appareil envoie un accusé au relais
  (`item.ack`). Il est chiffré avec la clé de l'élément : seuls les appareils qui peuvent lire
  l'élément peuvent le lire. Le relais le garde avec l'élément (il expire et change de salle avec
  lui) et le transmet au groupe (évènement `ack`). Un accusé émis hors ligne est envoyé à la
  connexion suivante. « Tous » désigne les appareils pour lesquels l'élément a été chiffré, sauf
  l'expéditeur, s'ils sont encore dans le groupe : tous les appareils affichent les mêmes coches.
- **Épingles** : épingler ou désépingler un élément envoie au relais son état (`item.pin`),
  chiffré avec la clé de l'élément et de la même taille dans les deux cas : le relais ne sait pas
  quels éléments sont épinglés. Il le garde avec l'élément et le transmet au groupe (évènement
  `pin`) ; le changement le plus récent l'emporte.
- **Taille de l'historique** : ce sont les appareils qui l'appliquent, puisque seuls eux savent
  ce qui est épinglé. Chaque appareil en ligne supprime les éléments non épinglés au-delà des N
  plus récents, à chaque nouvel élément et à la connexion ; un élément déposé par une demande de
  fichiers quand aucun appareil n'est en ligne est donc supprimé à la connexion suivante.
- **Limites tenues par le relais**, quoi que fassent les applis, réglables sur chaque serveur (par défaut,
  celles de la version gratuite) :
  - la durée de conservation (`MAX_TTL`) ;
  - la place de chaque groupe (`MAX_GROUP_STORAGE`) : la taille annoncée est réservée dès la création
    de l'élément, puis les octets reçus sont comptés. En-têtes, note, liens de partage et demandes de
    fichiers comptent aussi, et un contenu supprimé compte tant qu'un lien le garde. Au-delà, le relais
    répond `full` ; 1 Mo de marge laisse passer les textes et les changements de clé ;
  - le nombre d'éléments : `MAX_ITEMS` + `MAX_PINS`, épinglés compris. Le relais ne sait pas ce qui est
    épinglé, mais il sait quels éléments ne l'ont jamais été : il supprime d'abord les plus anciens
    de ceux-là.
- **Nombre d'épingles** (`MAX_PINS`) : tenu par les appareils, dans la limite du nombre total
  d'éléments ci-dessus.

## Liens de partage

Un lien de partage ouvre un élément de l'historique à une personne hors du groupe, dans un
navigateur, sans compte (`https://<relais>/s/#<secret>`).

1. L'appareil qui crée le lien tire un secret ; il envoie au relais l'identifiant qui en découle,
   l'en-tête chiffré de l'élément et la clé de l'élément scellée avec le secret (`share.create`).
2. La page `/s/` lit le secret après le `#`, demande le lien (`share.open`), ouvre la clé, puis lit
   les blocs à la demande (`share.chunk`) : une vidéo se lit pendant son téléchargement, comme dans
   l'appli.
3. Le relais garde les blocs tant que l'élément ou l'un de ses liens existe. Un élément supprimé
   du groupe, ou expiré, reste lisible par ses liens jusqu'à leur fin ; ses liens le suivent quand
   l'historique change de salle (retrait d'un appareil).

Le lien n'existe que sur l'appareil qui l'a créé, avec le second secret qui permet de changer sa
durée (`share.expire`) ou de le supprimer (`share.delete`).

## Demandes de fichiers

Une demande de fichiers permet à une personne hors du groupe d'envoyer des fichiers au groupe, depuis
un navigateur, sans compte (`https://<relais>/r/#<secret>`).

1. L'appareil qui crée la demande tire un secret et une paire de clés (X-Wing, comme les clés de
   pré-partage des appareils). La clé privée va dans l'état chiffré du groupe : tous les appareils
   peuvent ouvrir ce qui arrive, et gérer la demande. Il envoie au relais l'identifiant tiré du
   secret, et la clé publique avec le message, scellés avec le secret (`drop.create`).
2. La page `/r/` lit le secret après le `#`, ouvre la demande (`drop.open`), puis, pour chaque choix
   de fichiers, fabrique les aperçus, chiffre le contenu avec une clé tirée au hasard et chiffre cette
   clé pour la clé publique de la demande (`drop.item`, `chunk.put`, `drop.commit`). Plusieurs
   fichiers choisis d'un coup forment un dossier.
3. Le relais range l'élément dans la salle du groupe, avec la durée de conservation du groupe ;
   les appareils le reçoivent comme les autres. La demande suit le groupe
   quand l'historique change de salle (retrait d'un appareil).

N'importe quel appareil du groupe change la durée ou le message (`drop.update`) ou supprime la
demande (`drop.delete`).

## Protocole du relais

WebSocket sur `/ws`. Requêtes JSON `{ rid, op, … }`, réponses `{ rid, ok, … }`, évènements
`{ ev, … }` ; les blocs voyagent en trames binaires. Un appareil ouvre une connexion pour les
messages et une seconde, réservée aux blocs, pour qu'un gros envoi ne retarde jamais le reste.

| Opérations | Rôle |
|---|---|
| `hello` | entre dans une salle (identifiant opaque dérivé du secret du groupe) |
| `state.put`, `prekey.put` | état du groupe (chiffré, versionné), pré-clés publiques des appareils |
| `item.create`, `chunk.put`, `chunk.have`, `item.commit`, `chunk.get` | envoi et lecture d'un élément |
| `item.delete`, `items.clear`, `items.shorten` | suppression, rétention raccourcie (`items.trim` reste pour les anciennes versions) |
| `note.put` | note en direct (dernière version seulement) |
| `item.ack` | accusé de réception d'un élément (chiffré), gardé avec lui |
| `item.pin` | élément épinglé ou non (chiffré), gardé avec lui |
| `item.publish` | un élément local envoyé au serveur |
| `signal` | mise en relation WebRTC (transmis, jamais stocké) |
| `items.move`, `room.purge`, `room.delete` | retrait d'un appareil, dissolution |
| `pair.join`, `pair.send`, `pair.leave` | canal d'association temporaire |
| `share.create`, `share.expire`, `share.delete` | lien de partage : création, durée, suppression (par son créateur) |
| `share.open`, `share.chunk` | ouverture d'un lien et lecture de ses blocs, sans salle |
| `drop.create`, `drop.update`, `drop.delete` | demande de fichiers : création, durée et message, suppression (par un appareil du groupe) |
| `drop.open`, `drop.item`, `chunk.put`, `drop.have`, `drop.commit` | page d'une demande : envoi d'un élément au groupe, sans salle |

Évènements : `item`, `progress`, `ack`, `presence`, `state`, `prekey`, `note`, `deleted`, `refresh`,
`gone`, `signal`, `pair`, `pair.peer`.

Limites : 200 requêtes/s par connexion, 32 connexions par adresse IP, blocs de 1 Mio.
Le relais ne journalise ni contenu ni identifiant de salle.
