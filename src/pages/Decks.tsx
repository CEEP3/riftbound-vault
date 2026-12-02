import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CardImg, DomainPips } from '../components/common'
import { useData } from '../lib/data'
import { db, newDeck } from '../lib/db'
import { eur, unitPrice } from '../lib/data'
import { mainCount, textToDeck, validateDeck } from '../lib/rules'

export default function Decks() {
  const decks = useLiveQuery(() => db.decks.orderBy('updatedAt').reverse().toArray(), [], [])
  const { byId, cards, prices } = useData()
  const wish = useLiveQuery(() => db.wishlist.toArray(), [], [])
  const wishCount = wish.reduce((s, w) => s + w.qty, 0)
  const wishTotal = wish.reduce((s, w) => s + (unitPrice(prices[w.cardId], w.foil) ?? 0) * w.qty, 0)
  const nav = useNavigate()
  const [importing, setImporting] = useState(false)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState('')

  async function create() {
    const d = newDeck('Nouveau deck')
    await db.decks.put(d)
    nav('/decks/' + d.id)
  }
  async function doImport() {
    const { deck, unknown } = textToDeck(text, cards, newDeck('Deck importé'))
    const title = text.match(/^#\s*(.+)$/m)?.[1]
    if (title) deck.name = title.trim()
    await db.decks.put(deck)
    setMsg(unknown.length ? `Importé. Lignes non reconnues : ${unknown.join(' | ')}` : 'Deck importé.')
    setImporting(false); setText('')
    nav('/decks/' + deck.id)
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Mes decks</h1>
        <div className="actions">
          <button className="btn ghost small" onClick={() => setImporting(!importing)}>Importer</button>
          <button className="btn" onClick={create}>+ Nouveau deck</button>
        </div>
      </header>
      {importing && (
        <section className="box">
          <h3>Importer une liste</h3>
          <p className="muted small">Une carte par ligne : « 3 Nom de la carte » (sections « Légende: », « Champion: », « Runes: », « Champs de bataille: », « Réserve: » reconnues).</p>
          <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Légende:\n1 Jinx - Loose Cannon\nChampion:\n1 Jinx - Rebel\n...'} />
          <button className="btn" onClick={doImport} disabled={!text.trim()}>Importer</button>
        </section>
      )}
      {msg && <p className="toast-inline">{msg}</p>}
      <Link to="/souhaits" className="wish-banner">
        <span className="wish-heart">♥</span>
        <span><b>Liste de souhaits</b><br /><span className="muted small">{wishCount ? `${wishCount} carte(s) à acheter · ${eur(wishTotal)}` : 'Les cartes que tu veux acheter, toujours sur toi'}</span></span>
        <span className="muted">›</span>
      </Link>
      <div className="deck-list">
        {decks.map((d) => {
          const legend = d.legendId ? byId.get(d.legendId) : null
          const errors = validateDeck(d, byId).filter((i) => i.level === 'error').length
          return (
            <Link key={d.id} to={'/decks/' + d.id} className="deck-card">
              {legend ? <CardImg card={legend} w={240} /> : <div className="card-img placeholder"><span>Pas de légende</span></div>}
              <div>
                <b>{d.name}</b>
                <span className="muted small">{legend?.name ?? '—'}</span>
                {legend && <DomainPips domains={legend.domains} />}
                <span className="small">{mainCount(d)} cartes · {errors ? <span className="warn-text">{errors} problème(s)</span> : <span className="ok-text">Légal ✓</span>}</span>
              </div>
            </Link>
          )
        })}
      </div>
      {decks.length === 0 && <p className="empty">Aucun deck. Crée ton premier deck : choisis une légende, l'app filtre automatiquement les cartes jouables.</p>}
    </div>
  )
}
