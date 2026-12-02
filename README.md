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
| Prix par langue | [API CardTrader](https://www.cardtrader.com) (FR, EN, chinois, coréen) | Nécessite le secret GitHub `CARDTRADER_TOKEN` (Settings → Secrets and variables → Actions). Médiane des 3 offres Near Mint les moins chères. |
| Prix (repli) | Fichiers publics Cardmarket (`price_guide_22.json`) | Associés aux cartes par set et par nom. Pour les variantes d'un même nom, l'association se fait par ordre et reste approximative. |
| Images | CDN officiel Riot | Mises en cache par l'app pour un usage hors ligne. |

Les règles de construction de deck sont centralisées dans `src/lib/rules.ts`. Les sets annoncés se trouvent dans `src/pages/Roadmap.tsx`.

Les données (collection et decks) restent dans le navigateur (IndexedDB). Pense à faire des sauvegardes JSON.

---
Application non officielle, ni approuvée ni sponsorisée par Riot Games. Riftbound et League of Legends sont des marques de Riot Games, Inc.
