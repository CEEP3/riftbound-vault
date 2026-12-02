import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { db } from './db'
import type { Card, Meta, Price, SetInfo } from './types'

const RC = 'https://api.riftcodex.com'

export type Lang = 'fr' | 'en' | 'zh' | 'kr'
export const LANGS: { id: Lang; label: string; flag: string }[] = [
  { id: 'fr', label: 'Français', flag: '🇫🇷' },
  { id: 'en', label: 'Anglais', flag: '🇬🇧' },
  { id: 'zh', label: 'Chinois', flag: '🇨🇳' },
  { id: 'kr', label: 'Coréen', flag: '🇰🇷' },
]
/** [prix le plus bas, prix de référence, exemplaires en vente] */
export type LangStat = [number, number, number]
export type LangPrices = Partial<Record<string, LangStat>> // clés : fr, frF, en, enF, zh, zhF, kr, krF
export interface PriceInfo { v: number | null; src: Lang | 'cm'; n?: number; foilOnly?: boolean }

interface DataState {
  loading: boolean
  error: string | null
  cards: Card[]
  byId: Map<string, Card>
  sets: SetInfo[]
  setById: Map<string, SetInfo>
  prices: Record<string, Price>
  langPrices: Record<string, LangPrices>
  langPricesAt: string | null
  lang: Lang
  setLang: (l: Lang) => void
  /** Prix d'une carte dans la langue choisie (repli : Cardmarket toutes langues) */
  priceInfo: (cardId: string, foil?: boolean) => PriceInfo
  price: (cardId: string, foil?: boolean) => number | null
  meta: Meta | null
  liveAt: number | null
  refreshLive: () => Promise<string>
  isUpcoming: (c: Card) => boolean
}

const Ctx = createContext<DataState | null>(null)

// Même format compact que scripts/update-data.mjs
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function compactCard(c: any): Card {
  return {
    id: c.id, rid: c.riftbound_id, name: c.name, num: c.collector_number, set: c.set.set_id,
    type: c.classification.type, super: c.classification.supertype, rarity: c.classification.rarity,
    domains: c.classification.domain ?? [], energy: c.attributes.energy, might: c.attributes.might,
    power: c.attributes.power, text: c.text.plain ?? '', flavour: c.text.flavour ?? '',
    img: c.media.image_url, artist: c.media.artist, tags: c.tags ?? [], orientation: c.orientation,
    alt: !!c.metadata?.alternate_art, over: !!c.metadata?.overnumbered, sig: !!c.metadata?.signature,
    isNew: !!c.new, tcg: c.tcgplayer_id,
  }
}

const sortCards = (a: Card, b: Card) => a.set.localeCompare(b.set) || a.num - b.num

export function DataProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cards, setCards] = useState<Card[]>([])
  const [sets, setSets] = useState<SetInfo[]>([])
  const [prices, setPrices] = useState<Record<string, Price>>({})
  const [meta, setMeta] = useState<Meta | null>(null)
  const [liveAt, setLiveAt] = useState<number | null>(null)
  const [langPrices, setLangPrices] = useState<Record<string, LangPrices>>({})
  const [langPricesAt, setLangPricesAt] = useState<string | null>(null)
  const [lang, setLangState] = useState<Lang>(() => {
    try { return (localStorage.getItem('rb-lang') as Lang) || 'fr' } catch { return 'fr' }
  })
  const setLang = useCallback((l: Lang) => { setLangState(l); try { localStorage.setItem('rb-lang', l) } catch { /* ignore */ } }, [])

  useEffect(() => {
    const base = import.meta.env.BASE_URL + 'data/'
    const get = (f: string) => fetch(base + f).then((r) => (r.ok ? r.json() : Promise.reject(new Error(f))))
    Promise.all([get('cards.json'), get('sets.json'), get('prices.json').catch(() => ({})), get('meta.json').catch(() => null), db.cache.get('live'), get('prices-lang.json').catch(() => null)])
      .then(([c, s, p, m, live, lp]) => {
        if (lp) { setLangPrices(lp.prices ?? {}); setLangPricesAt(lp.updatedAt ?? null) }
        // Si une mise à jour en direct plus récente est en cache, elle a priorité
        const lv = live?.value as { cards: Card[]; sets: SetInfo[] } | undefined
        const staticAt = m ? Date.parse(m.updatedAt) : 0
        if (lv && live!.at > staticAt) {
          setCards(lv.cards); setSets(lv.sets); setLiveAt(live!.at)
        } else { setCards(c); setSets(s) }
        setPrices(p); setMeta(m)
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false))
  }, [])

  const refreshLive = useCallback(async () => {
    const all: Card[] = []
    for (let page = 1; ; page++) {
      const r = await fetch(`${RC}/cards?size=100&page=${page}`)
      if (!r.ok) throw new Error('Riftcodex indisponible (' + r.status + ')')
      const d = await r.json()
      all.push(...d.items.map(compactCard))
      if (page >= d.pages) break
    }
    const sr = await (await fetch(`${RC}/sets`)).json()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const newSets: SetInfo[] = sr.items.map((s: any) => ({ id: s.set_id, name: s.name, count: s.card_count, released: s.published_on?.slice(0, 10) }))
      .sort((a: SetInfo, b: SetInfo) => (a.released ?? '').localeCompare(b.released ?? ''))
    all.sort(sortCards)
    const before = cards.length
    const at = Date.now()
    await db.cache.put({ key: 'live', value: { cards: all, sets: newSets }, at })
    setCards(all); setSets(newSets); setLiveAt(at)
    const diff = all.length - before
    return diff > 0 ? `${diff} nouvelle(s) carte(s) ajoutée(s) !` : 'Base de cartes à jour.'
  }, [cards.length])

  const value = useMemo<DataState>(() => {
    const setById = new Map(sets.map((s) => [s.id, s]))
    const today = new Date().toISOString().slice(0, 10)
    // Ordre d'affichage : sets par date de sortie (Origins d'abord), puis numéro
    const order = new Map(sets.map((s, i) => [s.id, s.id.length > 3 || ['PR', 'OPP', 'JDG'].includes(s.id) ? 100 + i : i]))
    const sorted = [...cards].sort((a, b) => (order.get(a.set) ?? 999) - (order.get(b.set) ?? 999) || a.num - b.num || a.name.localeCompare(b.name))
    const priceInfo = (id: string, foil = false): PriceInfo => {
      const lp = langPrices[id]
      if (lp) {
        const exact = lp[lang + (foil ? 'F' : '')]
        if (exact) return { v: exact[1], src: lang, n: exact[2] }
        // Carte vendue seulement en foil (légendes…) : on prend le prix foil
        const other = !foil ? lp[lang + 'F'] : undefined
        if (other && !lp.en && !lp.zh && !lp.kr) return { v: other[1], src: lang, n: other[2], foilOnly: true }
      }
      return { v: unitPrice(prices[id], foil), src: 'cm' }
    }
    return {
      loading, error, cards: sorted, sets, prices, meta, liveAt, refreshLive, setById,
      langPrices, langPricesAt, lang, setLang, priceInfo, price: (id, foil) => priceInfo(id, foil).v,
      byId: new Map(cards.map((c) => [c.id, c])),
      isUpcoming: (c) => { const r = setById.get(c.set)?.released; return !!r && r > today },
    }
  }, [loading, error, cards, sets, prices, meta, liveAt, refreshLive, langPrices, langPricesAt, lang, setLang])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useData() {
  const v = useContext(Ctx)
  if (!v) throw new Error('DataProvider manquant')
  return v
}

/** Valeur unitaire d'une carte (tendance Cardmarket), foil si demandé */
export function unitPrice(p: Price | undefined, foil = false): number | null {
  if (!p) return null
  // Cardmarket renvoie 0 quand il n'y a pas assez de ventes : on l'ignore
  const pick = (...v: (number | null | undefined)[]) => v.find((x) => x != null && x > 0) ?? null
  if (foil) return pick(p.trendFoil, p.avg30Foil, p.lowFoil)
  return pick(p.trend, p.avg30, p.avg, p.low)
}

export const eur = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: n >= 1000 ? 0 : 2, maximumFractionDigits: n >= 1000 ? 0 : 2 })

export function cardmarketUrl(c: Card) {
  const q = c.name.replace(/\s*\([^)]*\)\s*$/, '').replace(' - ', ', ')
  return `https://www.cardmarket.com/fr/Riftbound/Products/Search?searchString=${encodeURIComponent(q)}`
}

/** URL d'image redimensionnée (CDN Sanity) */
export function thumb(url: string, w = 320) {
  return `${url}${url.includes('?') ? '&' : '?'}w=${w}&fm=webp&q=80`
}

export function normalize(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}
export function baseName(name: string) {
  return normalize(name.replace(/\s*\([^)]*\)\s*$/, ''))
}
