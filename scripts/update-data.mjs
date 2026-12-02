// Récupère toutes les cartes Riftbound (Riftcodex) et les prix Cardmarket,
// puis écrit public/data/{cards,sets,prices,meta}.json.
// Usage : npm run update-data   (à lancer chaque jour, ex. via GitHub Actions)
import { mkdir, writeFile } from 'node:fs/promises';

const RC = 'https://api.riftcodex.com';
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
const CM_GAME_ID = 22; // Riftbound chez Cardmarket
const OUT = new URL('../public/data/', import.meta.url);

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((res) => setTimeout(res, 1000 * 2 ** attempt));
    }
  }
}

async function fetchAllCards() {
  const all = [];
  for (let page = 1; ; page++) {
    const d = await getJson(`${RC}/cards?size=100&page=${page}`);
    all.push(...d.items);
    if (page >= d.pages) break;
  }
  return all;
}

/** "Vi - Piltover Enforcer (Signature)" -> "vi piltover enforcer" */
export function baseName(name) {
  return name
    .replace(/\s*\((?:[^)]*)\)\s*$/g, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function compactCard(c) {
  return {
    id: c.id,
    rid: c.riftbound_id,
    name: c.name,
    num: c.collector_number,
    set: c.set.set_id,
    type: c.classification.type,
    super: c.classification.supertype,
    rarity: c.classification.rarity,
    domains: c.classification.domain ?? [],
    energy: c.attributes.energy,
    might: c.attributes.might,
    power: c.attributes.power,
    text: c.text.plain ?? '',
    flavour: c.text.flavour ?? '',
    img: c.media.image_url,
    artist: c.media.artist,
    tags: c.tags ?? [],
    orientation: c.orientation,
    alt: !!c.metadata?.alternate_art,
    over: !!c.metadata?.overnumbered,
    sig: !!c.metadata?.signature,
    isNew: !!c.new,
    tcg: c.tcgplayer_id,
  };
}

function matchPrices(cards, sets, products, guides) {
  const guideById = new Map(guides.map((g) => [g.idProduct, g]));
  // Produits Cardmarket groupés par extension puis par nom normalisé
  const byExp = new Map();
  for (const p of products) {
    if (!byExp.has(p.idExpansion)) byExp.set(p.idExpansion, new Map());
    const m = byExp.get(p.idExpansion);
    const k = baseName(p.name);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(p);
  }
  for (const m of byExp.values()) for (const arr of m.values()) arr.sort((a, b) => a.idProduct - b.idProduct);

  // Extension(s) Cardmarket candidates pour chaque set Riftcodex :
  // l'ID fourni s'il existe, sinon celle qui partage le plus de noms de cartes.
  const setExp = new Map();
  for (const s of sets) {
    const given = s.cardmarket_id == null ? [] : [].concat(s.cardmarket_id).map(Number);
    const names = new Set(cards.filter((c) => c.set === s.set_id).map((c) => baseName(c.name)));
    let best = null, bestScore = 0;
    for (const [exp, m] of byExp) {
      let score = 0;
      for (const n of names) if (m.has(n)) score++;
      if (score > bestScore) { best = exp; bestScore = score; }
    }
    const exps = given.length ? given : best && bestScore >= Math.min(5, names.size) ? [best] : [];
    setExp.set(s.set_id, exps);
  }

  // Associe chaque variante (même set + même nom) aux produits dans l'ordre
  // (numéro de collection croissant <-> idProduct croissant).
  const groups = new Map();
  for (const c of cards) {
    const k = c.set + '|' + baseName(c.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const prices = {};
  let matched = 0;
  for (const [k, group] of groups) {
    const [set, name] = k.split('|');
    group.sort((a, b) => a.num - b.num || Number(a.sig) - Number(b.sig));
    let cands = [];
    for (const exp of setExp.get(set) ?? []) cands.push(...(byExp.get(exp)?.get(name) ?? []));
    if (!cands.length) continue;
    cands.sort((a, b) => a.idProduct - b.idProduct);
    group.forEach((c, i) => {
      const p = cands[Math.min(i, cands.length - 1)];
      const g = guideById.get(p.idProduct);
      if (!g) return;
      matched++;
      prices[c.id] = {
        cm: p.idProduct,
        exact: cands.length === group.length,
        trend: g.trend, avg: g.avg, low: g.low, avg7: g.avg7, avg30: g.avg30,
        trendFoil: g['trend-foil'], lowFoil: g['low-foil'], avg30Foil: g['avg30-foil'],
      };
    });
  }
  return { prices, matched, setExp: Object.fromEntries(setExp) };
}

const [rawCards, rawSets, cmProducts, cmGuide] = await Promise.all([
  fetchAllCards(),
  getJson(`${RC}/sets`),
  getJson(`${CM}/productList/products_singles_${CM_GAME_ID}.json`),
  getJson(`${CM}/priceGuide/price_guide_${CM_GAME_ID}.json`),
]);

const cards = rawCards.map(compactCard).sort((a, b) => a.set.localeCompare(b.set) || a.num - b.num);
const sets = rawSets.items
  .map((s) => ({ id: s.set_id, name: s.name, count: s.card_count, released: s.published_on?.slice(0, 10) }))
  .sort((a, b) => (a.released ?? '').localeCompare(b.released ?? ''));
const { prices, matched, setExp } = matchPrices(cards, rawSets.items, cmProducts.products, cmGuide.priceGuides);

await mkdir(OUT, { recursive: true });
await writeFile(new URL('cards.json', OUT), JSON.stringify(cards));
await writeFile(new URL('sets.json', OUT), JSON.stringify(sets, null, 1));
await writeFile(new URL('prices.json', OUT), JSON.stringify(prices));
await writeFile(
  new URL('meta.json', OUT),
  JSON.stringify({ updatedAt: new Date().toISOString(), cmPricesAt: cmGuide.createdAt, cards: cards.length, priced: matched, setExp }, null, 1),
);
console.log(`${cards.length} cartes, ${sets.length} sets, ${matched} prix associés`);
console.log(setExp);
