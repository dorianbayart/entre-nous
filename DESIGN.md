---
name: Entre Nous
description: Le copier-coller, en mieux.
colors:
  paper: "#f6f5f2"
  sheet: "#ffffff"
  ink: "#1b1b1a"
  pencil: "#6b6963"
  rule: "#e4e2dc"
  fir-green: "#2f5d50"
  on-fir: "#ffffff"
  fir-wash: "#e3ece8"
  brick: "#b3412e"
  sprout: "#3c9a6f"
  highlighter: "#f4e2a1"
  paper-dark: "#151515"
  sheet-dark: "#1f1f1e"
  ink-dark: "#ecebe7"
  pencil-dark: "#9a988f"
  rule-dark: "#2e2e2c"
  fir-green-dark: "#7fb8a3"
  on-fir-dark: "#10201b"
  fir-wash-dark: "#233630"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "72px"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.04em"
  lead:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.5
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  body-small:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.35
  code:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  icon: "18px"
  pill: "999px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "20px"
  lg: "28px"
  xl: "44px"
components:
  button-primary:
    backgroundColor: "{colors.fir-green}"
    textColor: "{colors.on-fir}"
    rounded: "{rounded.md}"
    padding: "13px 20px"
  button-secondary:
    backgroundColor: "{colors.fir-wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "13px 20px"
  card:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 16px"
  lang-switch:
    textColor: "{colors.pencil}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
---

# Design System: Entre Nous

## Overview

**Creative North Star: "Le mot glissé"**

Un petit mot passé de la main à la main, entre deux personnes qui se font confiance. Le site et
l'appli sont du papier (fond cassé, feuilles blanches), une seule encre (le vert sapin) et une
écriture simple. Rien ne crie : la confiance vient de la sobriété, de la lisibilité et des vraies
captures de l'appli, pas d'effets. Chaque élément ressemble à quelque chose qu'on pourrait plier et
glisser dans une poche : coins arrondis, bord fin, aucune ombre lourde.

Le même système sert l'appli (`web/public/app/app.css`) et le site (`web/public/landing.css`) : le
visiteur doit reconnaître sur la page d'accueil l'appli qu'il va installer. Mode clair et sombre
suivent le système ; en sombre, le papier devient ardoise et l'encre verte s'éclaircit.

Rejetés, explicitement : la startup SaaS générique (dégradés violets, grilles de cartes icône +
titre + texte, chiffres géants), le look « hacker » ou crypto (fond noir, néon, monospace partout
pour faire « sécurisé »), et la page d'outil open source brute (un README rendu tel quel, sans
hiérarchie ni visuel).

**Key Characteristics:**
- Une seule couleur d'accent, le vert sapin, réservée à l'action et aux liens.
- Fond papier cassé, surfaces blanches à bord fin, coins arrondis.
- Police du système, sans police web : rapide, familière, aucune ressource tierce.
- Colonne étroite de lecture (640 px), images plus larges que le texte (jusqu'à 1000 px).
- Les preuves sont de vraies captures de l'appli, jamais des illustrations.

## Colors

Une palette de papeterie : papier, feuille, encre, crayon, et une seule encre de couleur.

### Primary
- **Vert sapin** (#2f5d50 ; sombre #7fb8a3) : boutons principaux, liens, icône de l'appli, jauge
  des dons. C'est la seule couleur qui dit « agis ici ».
- **Lavis de sapin** (#e3ece8 ; sombre #233630) : boutons secondaires, fond de la jauge.

### Neutral
- **Papier** (#f6f5f2 ; sombre #151515) : fond de page.
- **Feuille** (#ffffff ; sombre #1f1f1e) : cartes, questions de la FAQ, tableaux.
- **Encre** (#1b1b1a ; sombre #ecebe7) : texte principal, titres.
- **Crayon** (#6b6963 ; sombre #9a988f) : texte secondaire, notes. L'appli garde encore #74726c
  (4,41:1 sur le papier, sous le seuil) : à aligner.
- **Trait** (#e4e2dc ; sombre #2e2e2c) : bords des cartes et des images.

### Appli seulement
- **Brique** (#b3412e ; sombre #e0806e) : erreurs et suppression.
- **Pousse** (#3c9a6f ; sombre #6fcf9f) : état actif (accusés de réception, interrupteurs).
- **Surligneur** (#f4e2a1 ; sombre #5b4d1c) : mots trouvés par la recherche.

### Named Rules
**La règle de l'encre unique.** Une seule couleur d'accent sur une page. Un deuxième vert, un bleu
de lien ou un dégradé, c'est une autre marque.

**La règle du crayon lisible.** Le texte « crayon » sert aux compléments, jamais au contenu qu'on
doit lire pour comprendre ; il garde un contraste d'au moins 4,5:1 sur papier et sur feuille.

## Typography

**Police :** celle du système (San Francisco, Segoe UI, Roboto), sans police web. Monospace
seulement pour les commandes et le code. Tailles en rem : elles suivent la taille de texte choisie
dans le navigateur.

### Hierarchy
- **Display** (700, 72px au plus, interligne 1.05, -0.04em) : l'accroche de la page d'accueil, toujours
  sur une seule ligne (taille qui suit la largeur de l'écran : 7,6vw sur téléphone).
- **Lead** (400, 20px, crayon ; 16px sur téléphone) : la phrase sous l'accroche, une ligne sur
  ordinateur, deux sur téléphone (retour après la virgule).
- **Brand** (700, 16px) : le nom « Entre Nous » à côté de l'icône, dans la barre du haut.
- **Body** (400, 16px, 1.55) : texte courant, colonne de 640 px au plus.
- **Body small** (400, 15px) : réponses de la FAQ, listes de faits.
- **Headline** (700, 22px, 1.3, -0.01em, encre ; 20px sous 480 px) : titres de section (h2), une phrase
  qui dit ce qu'on trouve dessous, avec les mots que les gens cherchent.
- **Title** (600, 17px, encre) : sous-titres (h3), groupes de la FAQ.
- **Note** (400, 13px, crayon) : tailles de fichiers, versions, plateformes.
- **Code** (13px, monospace) : blocs de commandes.

## Layout

- Page d'accueil : 1120 px au plus. Sous la vidéo, des bandes séparées par un trait fin : le titre à
  gauche (256 px), le contenu à droite en colonnes (étapes, fonctions, faits, plateformes, questions) ;
  tout s'empile sous 900 px. Jamais de longue colonne de texte.
- Autres pages : colonne centrée de 640 px avec 20 px de marge latérale ; l'appli, 560 px.
- Images « larges » : `min(1000px, 100vw - 32px)`, centrées sur la colonne.
- Rythme vertical : 56 px au-dessus d'un titre de section, 14 px en dessous ; 28 px avant les
  boutons d'action.
- Sous 480 px, les boutons d'action prennent toute la largeur ; sous 560 px, le schéma de
  chiffrement disparaît (le texte dit la même chose).
- Marges de sécurité (`env(safe-area-inset-*)`) en haut et en bas.

## Elevation & Depth

Plat, à plat sur le papier : les surfaces se distinguent par un fond blanc et un trait de 1 px.

**Shadow Vocabulary :**
- `0 1px 2px rgb(0 0 0 / .04), 0 12px 40px rgb(0 0 0 / .08)` : la vidéo de démonstration
  seulement, posée comme une photo sur la page.
- Appli : `0 1px 2px rgb(0 0 0 / 0.04), 0 4px 16px rgb(0 0 0 / 0.04)` sur les cartes, aucune ombre
  en mode sombre.

## Shapes

Coins arrondis partout, jamais d'angle vif : 12 px pour les boutons, les questions de la FAQ et les
figures, 16 px pour les grandes cartes, 8 px pour les blocs de code, 18 px pour l'icône,
pilule pour le sélecteur de langue. L'icône : deux feuilles qui se chevauchent sur un carré vert
sapin, la feuille de devant porte deux lignes de texte.

## Components

### Boutons
Larges et francs, au doigt : 13 × 20 px de marge, coins 12 px, gras. Principal en vert sapin,
secondaire en lavis. Au toucher, l'opacité baisse à 0,7. Désactivé : opacité 0,45, aucun clic.
Le bouton de téléchargement de l'appareil du visiteur passe en premier et en principal.

### Questions (details/summary)
Feuille blanche, trait 1 px, coins 12 px ; la question en gras, la réponse en crayon 15 px, les mots
importants remontés en encre. Une capture peut suivre la réponse, cliquable en grand.

### Haut de la page d'accueil
Une barre : icône et nom à gauche ; « Comment ça marche », « Confidentialité », « Installer », FAQ,
GitHub et le sélecteur de langue à droite (sur téléphone, seulement le nom et la langue). Puis
l'accroche en grand sur une ligne, une phrase, les deux boutons (le téléchargement de l'appareil du
visiteur, l'appli web), une seule note sous les boutons, et la vidéo, visible dès le premier écran.
Pas de QR code ni de liste de plateformes en haut.

### QR code
Sur ordinateur seulement, dans la bande « Installer » : QR code d'environ 104 px (pixels nets, sur
fond blanc même en sombre) et une phrase en crayon, « Sur ton téléphone ? Scanne ce code pour y
ouvrir cette page. »

### Vidéo de démonstration
Juste sous les boutons de téléchargement, plus large que le texte (1000 px au plus), coins 20 px.
Elle joue quand elle est à l'écran, sans son, en boucle ; un bouton rond en bas à droite la met en
pause. Avec « réduire les animations » ou l'économiseur de données, seule l'image fixe s'affiche.
Film et image fixe existent en clair et en sombre, comme les captures de la FAQ.

### Schémas de la documentation
Les schémas mermaid de `docs/` deviennent des SVG aux couleurs du site (papier, feuille, encre,
crayon, vert sapin), clair et sombre dans le même fichier. Plus larges que le texte sur ordinateur,
suivis d'un lien « Ouvrir le schéma en grand ».

### Tableaux
Feuille blanche à bord fin, coins 12 px, en-tête sur fond papier ; la ligne d'Entre Nous en lavis
de sapin. Plus large que le texte pour le comparatif ; sur téléphone, le comparatif devient une fiche par
outil (chaque valeur précédée du nom de sa colonne). Les autres tableaux défilent, atteignables au
clavier.

### Commandes
Bloc sur feuille, police à chasse fixe, coins 8 px ; un petit bouton « Copier » en haut à droite.
Une ligne trop longue défile, elle n'est jamais coupée.

### Focus
Contour de 2 px en vert sapin, décalé de 3 px, sur tout élément atteint au clavier. Un lien
« Aller au contenu » apparaît au premier appui sur Tab.

### Sélecteur de langue
Pilule discrète au bout de la barre du haut, en crayon, qui passe à l'encre au survol. Le choix est
retenu (cookie) : un navigateur en français qui choisit l'anglais n'est plus renvoyé sur `/fr/`.

### Jauge des dons
Barre de 8 px en lavis, remplie de vert sapin, avec une note en dessous. Sous 10 % de l'objectif,
seulement la note avec l'objectif, sans barre.

## Do's and Don'ts

### Do:
- **Do** montrer l'appli réelle (captures de `web/scripts/screenshots.mjs`) pour prouver ce qu'on dit.
- **Do** garder une seule couleur d'accent (#2f5d50 / #7fb8a3) pour l'action et les liens.
- **Do** fournir chaque visuel en clair et en sombre quand il montre l'interface.
- **Do** garder la police du système et aucune ressource tierce (CSP `'self'`).

### Don't:
- **Don't** utiliser de dégradés, de grilles de cartes icône + titre + texte ou de chiffres géants
  (look startup SaaS générique).
- **Don't** utiliser de fond noir néon ni de monospace pour faire « sécurisé » (look hacker ou crypto).
- **Don't** empiler du texte sans hiérarchie ni visuel (page d'outil open source brute).
- **Don't** ajouter d'ombre colorée, de flou décoratif ou de texte en dégradé.
- **Don't** utiliser d'emoji ou de caractères Unicode à la place des icônes.
