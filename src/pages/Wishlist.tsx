import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CardModal } from '../components/CardModal'
import { CardImg, useOwned, variantLabel } from '../components/common'
import { eur, normalize, unitPrice, useData } from '../lib/data'
import { addWish, db, markBought, setWishQty } from '../lib/db'
import type { Card, WishEntry } from '../lib/types'

type Sort = 'added' | 'price' | 'source' | 'set'

export default function Wishlist() {
  const { cards, byId, prices } = useData()
  const owned = useOwned()
  const wish = useLiveQuery(() => db.wishlist.toArray(), [], [] as WishEntry[])
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('added')
  const [pick, setPick] = useState<Card | null>(null)
  const [msg, setMsg] = useState('')
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500) }

  const rows = useMemo(() => {
    const r = wish.map((w) => ({ w, card: byId.get(w.cardId), price: unitPrice(prices[w.cardId], w.foil) })).filter((x) => x.card) as { w: WishEntry; card: Card; price: number | null }[]
    if (sort === 'added') r.sort((a, b) => b.w.addedAt - a.w.addedAt)
    if (sort === 'price') r.sort((a, b) => (b.price ?? 0) * b.w.qty - (a.price ?? 0) * a.w.qty)
    if (sort === 'source') r.sort((a, b) => a.w.source.localeCompare(b.w.source) || a.card.name.localeCompare(b.card.name))
    if (sort === 'set') r.sort((a, b) => a.card.set.localeCompare(b.card.set) || a.card.num - b.card.num)
    return r
  }, [wish, byId, prices, sort])

  const total = rows.reduce((s, r) => s + (r.price ?? 0) * r.w.qty, 0)
  const count = rows.reduce((s, r) => s + r.w.qty, 0)

  const suggestions = useMemo(() => {
    const t = normalize(q).split(' ').filter(Boolean)
    if (q.trim().length < 2) return []
    return cards.filter((c) => c.super !== 'Token' && t.every((x) => (/^\d+$/.test(x) ? c.num === Number(x) : normalize(`${c.name} ${c.set}`).includes(x)))).slice(0, 8)
  }, [q, cards])

  const asText = () => rows.map((r) => `${r.w.qty} ${r.card.name}${r.w.foil ? ' (foil)' : ''} [${r.card.set}-${r.card.num}]`).join('\n')

  async function share() {
    const text = `Ma liste de souhaits Riftbound (${count} cartes, ~${eur(total)})\n\n${asText()}`
    try {
      if (navigator.share) await navigator.share({ title: 'Liste de souhaits Riftbound', text })
      else { await navigator.clipboard.writeText(text); flash('Liste copiée') }
    } catch { /* partage annulé */ }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <Link to="/decks" className="muted small">← Decks</Link>
          <h1>Liste de souhaits</h1>
        </div>
        <span className="muted">{count} carte(s) · {eur(total)}</span>
      </header>

      <div className="row manual">
        <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ajouter une carte : nom ou code (ex. jinx, OGN 42)" aria-label="Ajouter une carte à la liste" />
      </div>
      {suggestions.length > 0 && (
        <div className="list suggest">
          {suggestions.map((c) => (
            <div key={c.id} className="list-row">
              <button className="list-thumb" onClick={() => setPick(c)}><CardImg card={c} w={120} /></button>
              <div className="list-main" onClick={() => setPick(c)}>
                <b>{c.name}</b>
                <span className="muted small">{c.set} {c.num} · {eur(unitPrice(prices[c.id]))}</span>
              </div>
              <button className="btn small" onClick={async () => { await addWish(c.id); flash(`+1 ${c.name}`); setQ('') }}>+ Ajouter</button>
            </div>
          ))}
        </div>
      )}

      <div className="actions">
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Trier">
          <option value="added">Tri : ajout récent</option>
          <option value="price">Tri : prix</option>
          <option value="source">Tri : par deck</option>
          <option value="set">Tri : set / numéro</option>
        </select>
        {rows.length > 0 && <>
          <button className="btn ghost small" onClick={share}>Partager / copier</button>
          <button className="btn ghost small danger" onClick={async () => { if (confirm('Vider toute la liste de souhaits ?')) await db.wishlist.clear() }}>Vider</button>
        </>}
      </div>
      {msg && <div className="toast">{msg}</div>}

      <div className="list">
        {rows.map(({ w, card, price }) => {
          const have = owned.get(card.id)
          return (
            <div key={w.cardId} className="list-row wish-row">
              <button className="list-thumb" onClick={() => setPick(card)}><CardImg card={card} w={120} /></button>
              <div className="list-main" onClick={() => setPick(card)}>
                <b>{card.name.replace(/\s*\([^)]*\)$/, '')}</b>
                <span className="muted small">{variantLabel(card)} · {card.set} {card.num} · {eur(price)} / u</span>
                <span className="small">
                  <span className="badge">{w.source}</span>
                  {have && <span className="muted"> déjà ×{have.qty + have.foil}</span>}
                </span>
              </div>
              <div className="wish-ctrl">
                <div className="qty-mini">
                  <button className="btn round" onClick={() => setWishQty(w.cardId, w.qty - 1)} aria-label="Moins">−</button>
                  <b>{w.qty}</b>
                  <button className="btn round" onClick={() => setWishQty(w.cardId, w.qty + 1)} aria-label="Plus">+</button>
                </div>
                <label className="check small"><input type="checkbox" checked={w.foil} onChange={(e) => db.wishlist.update(w.cardId, { foil: e.target.checked })} /> Foil</label>
                <button className="btn small bought" onClick={async () => { await markBought(w.cardId); flash(`✓ ${card.name} ajoutée à ta collection`) }}>✓ Acheté</button>
              </div>
            </div>
          )
        })}
        {rows.length === 0 && (
          <p className="empty">
            Ta liste est vide. Ajoute des cartes avec la recherche ci-dessus, depuis la fiche d'une carte (« ♡ Liste de souhaits »),
            ou depuis un deck (onglet « Stats & achats » → « Ajouter les manquantes »).
          </p>
        )}
      </div>
      {rows.length > 0 && <p className="muted small">« ✓ Acheté » retire 1 exemplaire de la liste et l'ajoute à ta collection.</p>}
      {pick && <CardModal card={pick} onClose={() => setPick(null)} />}
    </div>
  )
}
