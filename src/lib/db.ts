import Dexie, { type EntityTable } from 'dexie'
import type { Card, Deck, OwnedEntry, WishEntry } from './types'

export const db = new Dexie('riftbound-vault') as Dexie & {
  owned: EntityTable<OwnedEntry, 'cardId'>
  decks: EntityTable<Deck, 'id'>
  cache: EntityTable<{ key: string; value: unknown; at: number }, 'key'>
  wishlist: EntityTable<WishEntry, 'cardId'>
}
db.version(1).stores({ owned: 'cardId, updatedAt', decks: 'id, updatedAt', cache: 'key' })
db.version(2).stores({ wishlist: 'cardId, addedAt' })

/** Ajoute (ou augmente) une carte dans la liste de souhaits */
export async function addWish(cardId: string, qty = 1, source = 'Catalogue') {
  await db.transaction('rw', db.wishlist, async () => {
    const cur = await db.wishlist.get(cardId)
    if (cur) await db.wishlist.update(cardId, { qty: cur.qty + qty })
    else await db.wishlist.put({ cardId, qty, foil: false, source, note: '', addedAt: Date.now() })
  })
}

export async function setWishQty(cardId: string, qty: number) {
  if (qty <= 0) await db.wishlist.delete(cardId)
  else await db.wishlist.update(cardId, { qty })
}

/** Marque une carte comme achetée : retirée de la liste et ajoutée à la collection */
export async function markBought(cardId: string, qty = 1) {
  const cur = await db.wishlist.get(cardId)
  if (!cur) return
  await addOwned(cardId, qty, cur.foil)
  await setWishQty(cardId, cur.qty - qty)
}

export async function addOwned(cardId: string, delta: number, foil = false) {
  await db.transaction('rw', db.owned, async () => {
    const cur = (await db.owned.get(cardId)) ?? { cardId, qty: 0, foil: 0, updatedAt: 0 }
    if (foil) cur.foil = Math.max(0, cur.foil + delta)
    else cur.qty = Math.max(0, cur.qty + delta)
    cur.updatedAt = Date.now()
    if (cur.qty + cur.foil === 0) await db.owned.delete(cardId)
    else await db.owned.put(cur)
  })
}

export function newDeck(name: string, legend?: Card): Deck {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    name,
    legendId: legend?.id ?? null,
    championId: null,
    zones: { main: {}, runes: {}, battlefields: {}, side: {} },
    notes: '',
    createdAt: now,
    updatedAt: now,
  }
}

/** Sauvegarde complète (collection + decks) au format JSON */
export async function exportBackup() {
  const data = { app: 'riftbound-vault', version: 1, exportedAt: new Date().toISOString(), owned: await db.owned.toArray(), decks: await db.decks.toArray(), wishlist: await db.wishlist.toArray() }
  return new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
}

export async function importBackup(file: File, mode: 'merge' | 'replace') {
  const data = JSON.parse(await file.text())
  if (data.app !== 'riftbound-vault') throw new Error('Fichier non reconnu')
  await db.transaction('rw', db.owned, db.decks, db.wishlist, async () => {
    if (mode === 'replace') { await db.owned.clear(); await db.decks.clear(); await db.wishlist.clear() }
    if (mode === 'merge') {
      for (const o of data.owned as OwnedEntry[]) {
        const cur = await db.owned.get(o.cardId)
        await db.owned.put(cur ? { ...cur, qty: Math.max(cur.qty, o.qty), foil: Math.max(cur.foil, o.foil) } : o)
      }
    } else await db.owned.bulkPut(data.owned)
    await db.decks.bulkPut(data.decks)
    if (Array.isArray(data.wishlist)) await db.wishlist.bulkPut(data.wishlist)
  })
}

export function download(blob: Blob, filename: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
