# Rift Vault : collection et decks Riftbound

Application web (installable sur téléphone) pour le jeu de cartes **Riftbound**.

- **Catalogue complet** : toutes les cartes de tous les sets, variantes comprises (alt art, signées, overnumbered), avec recherche et filtres.
- **Collection** : quantités normales et foil, valeur totale, progression par set, sauvegarde JSON et export CSV.
- **Scanner** : la caméra lit le nom et le numéro de collection de la carte (OCR dans le navigateur, sans serveur), puis tu confirmes la variante.
- **Prix** : guide des prix public Cardmarket (tendance, moyenne sur 30 jours, prix plancher, foil), mis à jour chaque nuit.
- **Deck builder** : légende, champion, deck principal, runes, champs de bataille et réserve, avec vérification des règles, courbe d'énergie, cartes manquantes et coût pour compléter le deck. Import et export en texte.
- **Calendrier** : sets parus, sets annoncés, et cartes révélées des prochains sets (badge « À venir »), utilisables dans les decks.

## Lancer en local

```bash
npm install
npm run update-data   # télécharge cartes + prix dans public/data
npm run dev
```

## Mise en ligne

Le workflow `.github/workflows/deploy.yml` publie l'app sur GitHub Pages à chaque push, puis chaque nuit avec les nouvelles cartes et les prix du jour.
Pour l'activer : dans le dépôt GitHub, ouvre Settings → Pages → Source : « GitHub Actions ».

## Sources de données

| Donnée | Source | Notes |
|---|---|---|
| Cartes | [Riftcodex](https://riftcodex.com) (API ouverte) | Le bouton « Chercher les nouvelles cartes » dans Calendrier interroge l'API en direct, utile pendant les spoilers. |
| Prix | Fichiers publics Cardmarket (`price_guide_22.json`) | Associés aux cartes par set et par nom. Pour les variantes d'un même nom, l'association se fait par ordre et reste approximative. |
| Images | CDN officiel Riot | Mises en cache par l'app pour un usage hors ligne. |

Les règles de construction de deck sont centralisées dans `src/lib/rules.ts`. Les sets annoncés se trouvent dans `src/pages/Roadmap.tsx`.

Les données (collection et decks) restent dans le navigateur (IndexedDB). Pense à faire des sauvegardes JSON.

---
Application non officielle, ni approuvée ni sponsorisée par Riot Games. Riftbound et League of Legends sont des marques de Riot Games, Inc.

## WikiClick (jeu)

Mini-jeu autonome dans `public/wikiclick/` (HTML, CSS et JS sans dépendance) : relier deux pages Wikipédia en français en un minimum de clics.
Il est publié avec le site, à l'adresse `/wikiclick/`. En local : `npm run dev`, puis ouvrir `http://localhost:5173/wikiclick/`.

- Modes : partie rapide (facile, normal, expert ; 1, 3 ou 5 manches), défi du jour (départ tiré de la une de Wikipédia), parcours personnalisé et défi par lien.
- Score sur 5 000 par manche selon les clics et le temps (chrono arrêté pendant les chargements) ; Ctrl+F pénalisé, retour compté comme un clic.
- Cote de Bronze à Légende et classements enregistrés sur l'appareil (pas encore de classement en ligne).
