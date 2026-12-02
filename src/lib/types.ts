export type Domain = 'Fury' | 'Calm' | 'Mind' | 'Body' | 'Chaos' | 'Order'
export const DOMAINS: Domain[] = ['Fury', 'Calm', 'Mind', 'Body', 'Chaos', 'Order']
export const DOMAIN_FR: Record<string, string> = {
  Fury: 'Fureur', Calm: 'Calme', Mind: 'Esprit', Body: 'Corps', Chaos: 'Chaos', Order: 'Ordre',
}
export const CARD_TYPES = ['Legend', 'Unit', 'Spell', 'Gear', 'Rune', 'Battlefield'] as const
export const TYPE_FR: Record<string, string> = {
  Legend: 'Légende', Unit: 'Unité', Spell: 'Sort', Gear: 'Équipement', Rune: 'Rune', Battlefield: 'Champ de bataille',
}
export const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Showcase', 'Promo'] as const
export const RARITY_FR: Record<string, string> = {
  Common: 'Commune', Uncommon: 'Peu commune', Rare: 'Rare', Epic: 'Épique', Showcase: 'Showcase', Promo: 'Promo',
}

export interface Card {
  id: string
  rid: string
  name: string
  num: number
  set: string
  type: string
  super: string | null
  rarity: string
  domains: string[]
  energy: number | null
  might: number | null
  power: number | null
  text: string
  flavour: string
  img: string
  artist: string
  tags: string[]
  orientation: string
  alt: boolean
  over: boolean
  sig: boolean
  isNew: boolean
  tcg: string | null
}

export interface SetInfo {
  id: string
  name: string
  count: number
  released?: string
}

export interface Price {
  cm: number
  exact: boolean
  trend?: number | null
  avg?: number | null
  low?: number | null
  avg7?: number | null
  avg30?: number | null
  trendFoil?: number | null
  lowFoil?: number | null
  avg30Foil?: number | null
}

export interface Meta {
  updatedAt: string
  cmPricesAt?: string
  cards: number
  priced: number
}

export interface OwnedEntry {
  cardId: string
  qty: number
  foil: number
  updatedAt: number
}

export type DeckZone = 'main' | 'runes' | 'battlefields' | 'side'
export interface Deck {
  id: string
  name: string
  legendId: string | null
  championId: string | null
  zones: Record<DeckZone, Record<string, number>>
  notes: string
  createdAt: number
  updatedAt: number
}

export interface WishEntry {
  cardId: string
  qty: number
  foil: boolean
  source: string // deck d'origine ou « Catalogue »
  note: string
  addedAt: number
}
