// Prix par langue (FR / EN / chinois / coréen) depuis l'API officielle CardTrader.
// Pour chaque carte, langue et finition (normale / foil) :
//   low = offre la moins chère, ref = médiane des 3 exemplaires les moins chers, n = exemplaires en vente
// Les annonces aberrantes (plus de 4x la cote Cardmarket) sont écartées.
// (état Near Mint ou Mint, non signées, non altérées, non gradées).
// Usage : CARDTRADER_TOKEN=... npm run lang-prices
// Sans jeton, le script ne fait rien et garde le fichier existant.
import { readFile, writeFile } from 'node:fs/promises'

const API = 'https://api.cardtrader.com/api/v2'
const GAME_ID = 22 // Riftbound chez CardTrader
const TOKEN = process.env.CARDTRADER_TOKEN
const DATA = new URL('../public/data/', import.meta.url)
const LANGS = { fr: 'fr', en: 'en', 'zh-CN': 'zh', kr: 'kr' }
// Codes d'extension CardTrader -> codes de set Riftcodex
const SET_MAP = { 'promo-rift': 'PR', op: 'OPP' }

if (!TOKEN) {
  console.log('CARDTRADER_TOKEN absent : prix par langue non mis à jour.')
  process.exit(0)
}

async function api(path) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(API + path, { headers: { Authorization: `Bearer ${TOKEN}` } })
      if (r.status === 429) throw new Error('429')
      if (!r.ok) throw new Error(`${r.status} ${path}`)
      return await r.json()
    } catch (e) {
      if (i >= 5) throw e
      await new Promise((res) => setTimeout(res, 1500 * 2 ** i))
    }
  }
}

const baseName = (n) => n.replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const cards = JSON.parse(await readFile(new URL('cards.json', DATA), 'utf8'))
const byTcg = new Map()
for (const c of cards) if (c.tcg) { if (!byTcg.has(c.tcg)) byTcg.set(c.tcg, []); byTcg.get(c.tcg).push(c) }
const bySetNum = new Map()
for (const c of cards) { const k = `${c.set}|${c.num}`; if (!bySetNum.has(k)) bySetNum.set(k, []); bySetNum.get(k).push(c) }

/** Carte Riftcodex correspondant à un blueprint CardTrader */
function matchCard(bp, setCode) {
  const t = bp.tcg_player_id ? byTcg.get(String(bp.tcg_player_id)) : null
  if (t?.length === 1) return t[0]
  const num = parseInt(bp.fixed_properties?.collector_number ?? '', 10)
  const cands = (t?.length ? t : bySetNum.get(`${setCode}|${num}`)) ?? []
  const same = cands.filter((c) => baseName(c.name) === baseName(bp.name))
  const pool = same.length ? same : cands
  if (pool.length <= 1) return pool[0]
  // Plusieurs variantes au même numéro : on se fie au nom du blueprint (signature, alt art…)
  const v = (bp.version ?? '') + ' ' + bp.name
  return pool.find((c) => (c.sig === /signature|signed/i.test(v)) && (c.alt === /alternate|alt art/i.test(v))) ?? pool[0]
}

const cm = JSON.parse(await readFile(new URL('prices.json', DATA), 'utf8'))
const pos = (...v) => v.find((x) => x != null && x > 0)

function stats(offers, cmRef) {
  if (cmRef) offers = offers.filter((o) => o.cents / 100 <= cmRef * 4 + 0.5)
  if (!offers.length) return null
  offers.sort((a, b) => a.cents - b.cents)
  let n = 0
  const lowest = []
  for (const o of offers) {
    n += o.qty
    for (let q = 0; q < o.qty && lowest.length < 3; q++) lowest.push(o.cents)
  }
  return [offers[0].cents / 100, lowest[Math.floor((lowest.length - 1) / 2)] / 100, n]
}

const expansions = (await api('/expansions')).filter((e) => e.game_id === GAME_ID)
const out = {}
let offersSeen = 0, matched = 0
for (const exp of expansions) {
  const setCode = SET_MAP[exp.code] ?? exp.code.toUpperCase()
  const blueprints = await api(`/blueprints/export?expansion_id=${exp.id}`)
  const bpCard = new Map()
  for (const bp of blueprints) { const c = matchCard(bp, setCode); if (c) bpCard.set(bp.id, c) }
  if (!bpCard.size) { console.log(`  ${exp.name} : aucune carte connue, ignorée`); continue }
  const market = await api(`/marketplace/products?expansion_id=${exp.id}`)
  for (const [bpId, offers] of Object.entries(market)) {
    const card = bpCard.get(Number(bpId))
    if (!card) continue
    const groups = {}
    for (const o of offers) {
      const p = o.properties_hash ?? {}
      offersSeen++
      if (o.graded || p.signed || p.altered || !['Near Mint', 'Mint'].includes(p.condition)) continue
      const lang = LANGS[p.riftbound_language]
      if (!lang || !o.price?.cents || o.price.currency !== 'EUR') continue
      const key = lang + (p.riftbound_foil ? 'F' : '')
      ;(groups[key] ??= []).push({ cents: o.price.cents, qty: o.quantity ?? 1 })
    }
    const entry = out[card.id] ?? {}
    const c = cm[card.id]
    for (const [k, list] of Object.entries(groups)) {
      const ref = k.endsWith('F') ? pos(c?.trendFoil, c?.avg30Foil, c?.trend, c?.avg30) : pos(c?.trend, c?.avg30, c?.avg)
      const s = stats(list, ref)
      // Si deux blueprints tombent sur la même carte, on garde le moins cher
      if (s && (!entry[k] || s[1] < entry[k][1])) entry[k] = s
    }
    if (Object.keys(entry).length) { out[card.id] = entry; matched++ }
  }
  console.log(`  ${exp.name} : ${bpCard.size} cartes associées`)
  await new Promise((r) => setTimeout(r, 400))
}

await writeFile(new URL('prices-lang.json', DATA), JSON.stringify({ updatedAt: new Date().toISOString(), source: 'CardTrader', prices: out }))
const withFr = Object.values(out).filter((e) => e.fr || e.frF).length
console.log(`${offersSeen} offres analysées, ${Object.keys(out).length} cartes avec prix par langue (${withFr} avec une offre FR)`)
