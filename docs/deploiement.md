# Héberger son propre serveur relais
[English](en/deployment.md)

Le relais est un seul conteneur Docker (Node + Redis en mémoire). Il sert aussi la page d'accueil
et l'appli web (`/app/`) ; les applis se téléchargent depuis les releases GitHub. Il ne voit que des données
chiffrées (voir [la page Sécurité](securite.md)), mais l'héberger soi-même permet de ne dépendre de
personne et de garder les métadonnées (adresses IP, heures d'envoi) chez soi.

- [Ce qu'il faut](#ce-quil-faut)
- [Démarrer le relais](#démarrer-le-relais)
- [HTTPS : le reverse proxy](#https--le-reverse-proxy)
- [Réglages](#réglages)
- [Faire pointer les applis sur ton relais](#faire-pointer-les-applis-sur-ton-relais)
- [Les applis à télécharger](#les-applis-à-télécharger)
- [Un relais à la maison](#un-relais-à-la-maison)
- [Mettre à jour](#mettre-à-jour)

## Ce qu'il faut

- Une machine avec Docker et Docker Compose : un petit VPS, un NAS, un Raspberry Pi (le relais
  tourne aussi sur ARM).
- Un nom de domaine et **HTTPS** avec un vrai certificat : sans contexte sécurisé, les téléphones
  n'ont ni caméra (scanner le QR code), ni presse-papier, ni appli installable.
- De la mémoire pour les contenus en attente : tout vit en RAM. 4 Go conviennent à un usage
  personnel ou familial ; c'est la limite qui borne l'espace disponible.

```mermaid
flowchart LR
  Internet(("Appareils")) -- "HTTPS / WSS :443" --> Proxy["Reverse proxy<br/>certificat TLS"]
  Proxy -- "HTTP 127.0.0.1:8080<br/>(WebSocket sur /ws)" --> Relais["Conteneur entrenous<br/>Node + Redis en RAM"]
```

## Démarrer le relais

```sh
git clone https://github.com/dorianbayart/entre-nous.git
cd entre-nous
docker compose up -d --build
curl http://127.0.0.1:8080/healthz      # → ok
```

Le `docker-compose.yml` du dépôt publie le relais sur `127.0.0.1:8080` seulement : il attend un
reverse proxy devant lui. Il durcit aussi le conteneur (lecture seule, aucune capacité, pas
d'élévation de privilèges, `mem_limit: 4g`).

## HTTPS : le reverse proxy

Le proxy doit transmettre le **WebSocket** (`/ws`) et l'adresse du client dans `X-Forwarded-For`
(le relais limite à 32 connexions par adresse IP : sans elle, tous les appareils sembleraient venir
du proxy). Ne laisse pas un client fournir son propre `X-Forwarded-For` : le relais en prend la
première valeur.

### Caddy (le plus simple : certificat automatique)

```caddy
entrenous.example.org {
    reverse_proxy 127.0.0.1:8080
}
```

Caddy gère le WebSocket et remplace `X-Forwarded-For` par l'adresse du client.

### Traefik (labels Docker)

Retire `ports:` du compose et branche le conteneur sur le réseau de Traefik :

```yaml
services:
  entrenous:
    # … comme dans docker-compose.yml, sans « ports: »
    networks: [frontend]
    labels:
      - traefik.enable=true
      - traefik.http.routers.entrenous.rule=Host(`entrenous.example.org`)
      - traefik.http.routers.entrenous.entrypoints=websecure
      - traefik.http.routers.entrenous.tls.certresolver=letsencrypt
      - traefik.http.services.entrenous.loadbalancer.server.port=8080
networks:
  frontend:
    external: true
```

### nginx

```nginx
server {
    listen 443 ssl http2;
    server_name entrenous.example.org;
    ssl_certificate     /etc/letsencrypt/live/entrenous.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/entrenous.example.org/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;   # l'adresse réelle, pas celle annoncée par le client
        proxy_read_timeout 1h;
        proxy_buffering off;
    }
}
```

## Réglages

Variables d'environnement du conteneur (dans `docker-compose.yml`). Les valeurs par défaut de `MAX_TTL`,
`MAX_ITEMS`, `MAX_PINS` et `MAX_GROUP_STORAGE` sont celles de la version gratuite ; sur ton serveur,
change-les comme tu veux :

| Variable | Défaut | Rôle |
|---|---|---|
| `MAX_STORAGE` | `0` | quota total des contenus (`500m`, `2g`…), `0` = illimité, borné par la mémoire |
| `MAX_TTL` | `1d` | durée de conservation maximale qu'un groupe peut choisir (`7d`, `30d`…) |
| `MAX_ITEMS` | `10` | nombre d'éléments maximal de l'historique d'un groupe, `0` = illimité |
| `MAX_PINS` | `1` | nombre d'éléments épinglés d'un groupe, `0` = illimité |
| `MAX_GROUP_STORAGE` | `25m` | place des contenus de chaque groupe (`500m`, `2g`…), `0` = illimitée |
| `PERSIST` | `false` | `true` + un volume sur `/data` : l'historique survit aux redémarrages |
| `PORT` | `8080` | port d'écoute dans le conteneur |
| `IDLE_AFTER` | `10m` | inactivité après laquelle `scripts/auto-update.sh` peut redémarrer le relais |
| `RELEASES` | `dorianbayart/entre-nous` | dépôt GitHub dont la dernière release est annoncée aux applis ; `off` : aucune |
| `LIBERAPAY` | `0xdba` | compte Liberapay dont la page d'accueil montre les dons, par rapport à l'objectif ; `off` : aucun |

- **Mémoire** : Redis prend 80 % de `mem_limit` (ou `MAX_STORAGE`, si c'est moins). À 90 % de cette place,
  le relais refuse les nouveaux fichiers et les applis disent qu'il est saturé ; les envois en cours
  continuent jusqu'à 95 %, les textes et les changements de clé jusqu'à 98 %. L'espace restant est affiché
  dans les réglages des applis.
- **Persistance** : par défaut, rien n'est écrit sur disque et un redémarrage vide le relais. Les
  associations ne sont pas perdues (elles vivent sur les appareils, qui republient l'état du groupe
  à la connexion) ; seul l'historique en attente disparaît. Avec `PERSIST=true`, décommente le volume
  dans le compose ; `docker compose down -v` efface tout.
- **Nouvelles versions** : le relais consulte la dernière release GitHub toutes les heures et
  transmet son numéro aux applis, qui proposent alors la mise à jour ; les appareils, eux, ne
  contactent jamais GitHub. La page d'accueil y prend aussi la taille des fichiers (`/release.json`).
- **Journaux** : le relais n'écrit ni contenu ni identifiant de salle. Configure ton proxy dans le
  même esprit si tu veux éviter de garder les adresses IP.

## Faire pointer les applis sur ton relais

Un groupe appartient à un relais : c'est celui de l'appareil qui l'a créé, et il est inscrit dans
le lien d'invitation. **Un appareil qui rejoint par un QR code de ton relais utilise donc ton relais
pour ce groupe**, quelle que soit sa configuration. Il suffit que le premier appareil crée le groupe
sur ton relais.

**Dans les applis Mac, Android, Linux et Windows** : **Réglages → Serveur → Adresse du serveur**,
puis **Changer de serveur**. L'appli vérifie que le serveur répond, puis :

- les groupes créés ensuite le sont sur ce serveur ;
- un groupe où l'appareil est seul (le groupe « Mes appareils » créé au premier lancement) y passe
  aussitôt ;
- un groupe déjà partagé avec d'autres appareils reste sur son serveur.

Un champ vide ramène au serveur par défaut. **L'appli web**, elle, utilise toujours le relais qui la
sert (`https://entrenous.example.org/app/`).

Le serveur par défaut peut aussi être choisi à la compilation ou sans ouvrir l'appli :

| Appli | Serveur par défaut |
|---|---|
| Mac | `RELAY=https://… macos/build-app.sh`, ou `defaults write dev.0xdba.entrenous relay https://…` |
| Linux, Windows | `ENTRENOUS_RELAY=https://… desktop/build.sh` ; ou, au lancement, la variable `ENTRENOUS_RELAY` ou un fichier `relay` dans `~/.config/dev.xdba.entrenous/` (Linux), `%APPDATA%\dev.xdba.entrenous\` (Windows) |
| Android | `web/src/platform/android.ts`, avant `android/build.sh` |

Les applis exigent un relais en HTTPS (sauf `http://127.0.0.1` pour le développement).

## Les applis à télécharger

Les boutons de la page d'accueil pointent vers la dernière release GitHub
(`…/releases/latest/download/Entre-Nous-mac.zip`, etc.), que la CI publie à chaque push sur
`master` (voir [Développer Entre Nous](developpement.md)). Les anciennes adresses `/download/…` du relais
y redirigent.

Pour distribuer tes propres applis (un autre relais intégré, ta propre clé Android), publie-les
dans les releases de ton fork et règle `RELEASES` sur ce fork. L'APK doit être signé par ta clé
(créée au premier `android/build.sh`) ; son empreinte est publiée dans
`/.well-known/assetlinks.json` pour que les liens d'invitation ouvrent l'appli.

## Un relais à la maison

Possible sur un NAS ou un Raspberry Pi, avec deux contraintes :

- **HTTPS avec un certificat reconnu**, même en local. Le plus simple : un nom de domaine et un
  certificat obtenu par défi DNS (Caddy avec le module de ton registrar, Traefik), ou
  [Tailscale](https://tailscale.com/kb/1153/enabling-https) (`tailscale serve`), qui fournit une
  adresse HTTPS joignable par tes appareils où qu'ils soient.
- **Joignable de l'extérieur** si tu veux partager hors de chez toi : redirection du port 443 de la
  box, ou réseau privé (Tailscale, WireGuard). Sinon, le partage ne marche qu'à la maison.

Les transferts directs du mode local n'en dépendent pas : ils passent de toute façon d'un appareil
à l'autre ; le relais ne sert alors qu'aux annonces et à la mise en relation.

## Mettre à jour

À la main :

```sh
git pull
docker compose up -d --build
```

Ou automatiquement, en suivant les releases (le relais, l'appli web et les applis proposées
changent ensemble) : `scripts/auto-update.sh` regarde s'il y a une nouvelle release et, si oui, la
compile tout de suite. Il ne relance le relais que quand il n'y a rien à perdre : aucune
association en cours, aucune activité depuis 10 minutes (`IDLE_AFTER`), et aucun contenu gardé, sauf
avec `PERSIST=true` (l'historique est écrit sur disque à l'arrêt : la mise à jour se fait chaque jour). Il vérifie
chaque minute pendant 23 heures au plus, puis réessaie le lendemain. Une fois par jour suffit
(`crontab -e`) :

```
0 4 * * * /chemin/vers/entre-nous/scripts/auto-update.sh >> /chemin/vers/update.log 2>&1
```

Si ton `docker-compose.yml` est ailleurs que dans le clone (proxy, réglages à toi), indique son
dossier : `COMPOSE_DIR=/chemin/du/compose`. `FORCE=1` relance sans attendre.

Le script donne au relais le numéro de la release : les applis l'affichent dans **Réglages →
Serveur**. Un relais construit à la main (`docker compose up -d --build`) n'en a pas, sauf avec
`docker compose build --build-arg APP_VERSION=0.1.42`.

Sans `PERSIST`, la mise à jour vide le relais (l'historique en attente est perdu, les groupes
restent).
