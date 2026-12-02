import { baseName } from './data'
import type { Card, Deck, DeckZone } from './types'

// Règles de construction (format Constructed) — modifiables ici si Riot les fait évoluer.
export const RULES = {
  mainMin: 40,
  maxCopies: 3,
  maxSignature: 3,
  runes: 12,
  battlefields: 3,
  sideMax: 8,
}

export interface Issue { level: 'error' | 'warn'; msg: string }

export const championTag = (legend: Card | null | undefined) => legend?.tags[0] ?? null

export function legalDomains(legend: Card | null | undefined) {
  return new Set([...(legend?.domains ?? []), 'Colorless'])
}

/** La carte peut-elle aller dans cette zone pour cette légende ? */
export function canInclude(card: Card, legend: Card | null | undefined, zone: DeckZone): string | null {
  if (card.type === 'Legend') return 'Les légendes ne vont pas dans le deck'
  if (card.super === 'Token') return 'Les jetons ne se jouent pas dans le deck'
  if (zone === 'runes' && card.type !== 'Rune') return 'Seulement des runes ici'
  if (zone === 'battlefields' && card.type !== 'Battlefield') return 'Seulement des champs de bataille ici'
  if ((zone === 'main' || zone === 'side') && (card.type === 'Rune' || card.type === 'Battlefield')) return 'Va dans sa propre zone'
  if (!legend) return null
  const ok = legalDomains(legend)
  if (!card.domains.every((d) => ok.has(d))) return 'Domaine hors de ta légende'
  if (card.super === 'Signature' && !card.tags.includes(championTag(legend)!)) return 'Carte signature d’un autre champion'
  return null
}

export function zoneCount(z: Record<string, number>) {
  return Object.values(z).reduce((a, b) => a + b, 0)
}

export function mainCount(deck: Deck) {
  return zoneCount(deck.zones.main) + (deck.championId ? 1 : 0)
}

export function validateDeck(deck: Deck, byId: Map<string, Card>): Issue[] {
  const issues: Issue[] = []
  const legend = deck.legendId ? byId.get(deck.legendId) : null
  if (!legend) issues.push({ level: 'error', msg: 'Choisis une légende' })
  const champ = deck.championId ? byId.get(deck.championId) : null
  if (!champ) issues.push({ level: 'error', msg: 'Choisis ton champion (unité Champion de ta légende)' })
  else if (legend && !champ.tags.includes(championTag(legend)!)) issues.push({ level: 'error', msg: `Le champion doit être ${championTag(legend)}` })

  const mc = mainCount(deck)
  if (mc < RULES.mainMin) issues.push({ level: 'error', msg: `Deck principal : ${mc}/${RULES.mainMin} cartes minimum (champion inclus)` })

  // Exemplaires par nom (toutes zones jouables + champion + réserve)
  const copies = new Map<string, number>()
  const add = (id: string, n: number) => { const c = byId.get(id); if (c) copies.set(baseName(c.name), (copies.get(baseName(c.name)) ?? 0) + n) }
  Object.entries(deck.zones.main).forEach(([id, n]) => add(id, n))
  Object.entries(deck.zones.side).forEach(([id, n]) => add(id, n))
  if (deck.championId) add(deck.championId, 1)
  for (const [name, n] of copies) if (n > RULES.maxCopies) issues.push({ level: 'error', msg: `${n} exemplaires de « ${name} » (max ${RULES.maxCopies})` })

  let sig = 0
  for (const zone of ['main', 'side', 'runes', 'battlefields'] as DeckZone[]) {
    for (const [id, n] of Object.entries(deck.zones[zone])) {
      const c = byId.get(id)
      if (!c) { issues.push({ level: 'warn', msg: `Carte inconnue (${id})` }); continue }
      const why = canInclude(c, legend, zone)
      if (why) issues.push({ level: 'error', msg: `${c.name} : ${why}` })
      if (c.super === 'Signature' && zone === 'main') sig += n
    }
  }
  if (sig > RULES.maxSignature) issues.push({ level: 'error', msg: `${sig} cartes signature (max ${RULES.maxSignature})` })

  const rc = zoneCount(deck.zones.runes)
  if (rc !== RULES.runes) issues.push({ level: 'error', msg: `Runes : ${rc}/${RULES.runes}` })
  const bfNames = Object.keys(deck.zones.battlefields).map((id) => baseName(byId.get(id)?.name ?? id))
  const bc = zoneCount(deck.zones.battlefields)
  if (bc !== RULES.battlefields) issues.push({ level: 'error', msg: `Champs de bataille : ${bc}/${RULES.battlefields}` })
  if (new Set(bfNames).size !== bfNames.length || bc > Object.keys(deck.zones.battlefields).length)
    issues.push({ level: 'error', msg: 'Les champs de bataille doivent être tous différents' })
  const sc = zoneCount(deck.zones.side)
  if (sc > RULES.sideMax) issues.push({ level: 'warn', msg: `Réserve : ${sc}/${RULES.sideMax} max en tournoi` })
  return issues
}

/** Export texte lisible / partageable */
export function deckToText(deck: Deck, byId: Map<string, Card>) {
  const line = (id: string, n: number) => { const c = byId.get(id); return c ? `${n} ${c.name} [${c.set}-${c.num}]` : `${n} ${id}` }
  const out: string[] = [`# ${deck.name}`]
  if (deck.legendId) out.push('Légende:', line(deck.legendId, 1))
  if (deck.championId) out.push('Champion:', line(deck.championId, 1))
  const sec: [DeckZone, string][] = [['main', 'Deck principal'], ['battlefields', 'Champs de bataille'], ['runes', 'Runes'], ['side', 'Réserve']]
  for (const [z, label] of sec) {
    const e = Object.entries(deck.zones[z])
    if (e.length) out.push(`${label}:`, ...e.map(([id, n]) => line(id, n)))
  }
  return out.join('\n')
}

/** Import texte : lignes "3 Nom de carte [SET-123]" ou "3 Nom de carte" */
export function textToDeck(text: string, cards: Card[], deck: Deck): { deck: Deck; unknown: string[] } {
  const d: Deck = { ...deck, zones: { main: {}, runes: {}, battlefields: {}, side: {} }, legendId: null, championId: null }
  const unknown: string[] = []
  let section = 'main'
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim()
    if (!l || l.startsWith('#')) continue
    const h = l.toLowerCase()
    if (/^(l[ée]gende|legend)\s*:?$/.test(h)) { section = 'legend'; continue }
    if (/^champion\s*:?$/.test(h)) { section = 'champion'; continue }
    if (/^(deck|main|deck principal)\s*:?$/.test(h)) { section = 'main'; continue }
    if (/^(champs? de bataille|battlefields?)\s*:?$/.test(h)) { section = 'battlefields'; continue }
    if (/^runes?\s*:?$/.test(h)) { section = 'runes'; continue }
    if (/^(r[ée]serve|side ?board)\s*:?$/.test(h)) { section = 'side'; continue }
    const m = l.match(/^(\d+)\s*x?\s+(.+?)(?:\s*\[([A-Z]+)-(\d+)\])?$/i)
    if (!m) { unknown.push(l); continue }
    const n = Number(m[1])
    let card = m[3] ? cards.find((c) => c.set === m[3].toUpperCase() && c.num === Number(m[4]) && baseName(c.name) === baseName(m[2])) : undefined
    card ??= cards.find((c) => c.name.toLowerCase() === m[2].toLowerCase()) ?? cards.find((c) => baseName(c.name) === baseName(m[2]))
    if (!card) { unknown.push(l); continue }
    if (section === 'legend' || card.type === 'Legend') d.legendId = card.id
    else if (section === 'champion') d.championId = card.id
    else {
      const zone: DeckZone = card.type === 'Rune' ? 'runes' : card.type === 'Battlefield' ? 'battlefields' : section === 'side' ? 'side' : 'main'
      d.zones[zone][card.id] = (d.zones[zone][card.id] ?? 0) + n
    }
  }
  return { deck: d, unknown }
}
