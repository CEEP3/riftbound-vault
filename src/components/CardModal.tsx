import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { LANGS, cardmarketUrl, eur, unitPrice, useData } from '../lib/data'
import { addOwned, addWish, db, setWishQty } from '../lib/db'
import { canInclude } from '../lib/rules'
import { DOMAIN_FR, RARITY_FR, TYPE_FR, type Card, type DeckZone } from '../lib/types'
import { Badge, CardImg, CardText, DomainPips, useOwned, useVariants, variantLabel } from './common'

export function CardModal({ card: initial, onClose }: { card: Card; onClose: () => void }) {
  const [card, setCard] = useState(initial)
  const { prices, setById, isUpcoming, byId, langPrices, lang, setLang, priceInfo } = useData()
  const owned = useOwned().get(card.id)
  const variants = useVariants(card)
  const decks = useLiveQuery(() => db.decks.orderBy('updatedAt').reverse().toArray(), [], [])
  const [msg, setMsg] = useState('')
  const wished = useLiveQuery(() => db.wishlist.get(card.id), [card.id])
  const p = prices[card.id]

  useEffect(() => setCard(initial), [initial])
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  async function addToDeck(deckId: string) {
    const deck = await db.decks.get(deckId)
    if (!deck) return
    const legend = deck.legendId ? byId.get(deck.legendId) : null
    if (card.type === 'Legend') {
      deck.legendId = card.id
    } else if (card.super === 'Champion' && card.type === 'Unit' && !deck.championId && legend?.tags[0] && card.tags.includes(legend.tags[0])) {
      deck.championId = card.id
    } else {
      const zone: DeckZone = card.type === 'Rune' ? 'runes' : card.type === 'Battlefield' ? 'battlefields' : 'main'
      const why = canInclude(card, legend, zone)
      if (why) { setMsg('⚠ ' + why); return }
      deck.zones[zone][card.id] = (deck.zones[zone][card.id] ?? 0) + 1
    }
    deck.updatedAt = Date.now()
    await db.decks.put(deck)
    setMsg(`Ajoutée à « ${deck.name} »`)
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={card.name}>
        <button className="close" onClick={onClose} aria-label="Fermer">✕</button>
        <div className="modal-body">
          <div className="modal-art"><CardImg card={card} w={640} /></div>
          <div className="modal-info">
            <h2>{card.name}</h2>
            <div className="meta-line">
              <DomainPips domains={card.domains} />
              <Badge>{TYPE_FR[card.type] ?? card.type}</Badge>
              {card.super && <Badge>{card.super}</Badge>}
              <Badge tone={'r-' + card.rarity}>{RARITY_FR[card.rarity] ?? card.rarity}</Badge>
              {isUpcoming(card) && <Badge tone="new">À venir</Badge>}
            </div>
            <p className="muted small">
              {setById.get(card.set)?.name ?? card.set} · n° {card.num} · {card.domains.map((d) => DOMAIN_FR[d] ?? d).join(' / ')}
              {card.energy != null && ` · Coût ${card.energy}`}{card.power != null && ` · Puissance ${card.power}`}{card.might != null && ` · Force ${card.might}`}
            </p>
            {card.text && <CardText text={card.text} />}
            {card.flavour && <p className="flavour">{card.flavour}</p>}
            {card.tags.length > 0 && <p className="muted small">Tags : {card.tags.join(', ')}</p>}
            <p className="muted small">Illustration : {card.artist}</p>

            {variants.length > 1 && (
              <div className="variants">
                {variants.map((v) => (
                  <button key={v.id} className={'chip' + (v.id === card.id ? ' on' : '')} onClick={() => setCard(v)}>
                    {variantLabel(v)} · {v.set} {v.num}
                  </button>
                ))}
              </div>
            )}

            <section className="box">
              <h3>Valeur par langue</h3>
              {(() => {
                const lp = langPrices[card.id] ?? {}
                const main = priceInfo(card.id)
                const hasLang = LANGS.some((l) => lp[l.id] || lp[l.id + 'F'])
                return (
                  <>
                    <div className="price-main">
                      <b>{eur(main.v)}</b>
                      <span className="muted small">
                        {main.src === 'cm' ? `Cardmarket, toutes langues (aucune offre ${LANGS.find((l) => l.id === lang)!.label.toLowerCase()})` : `${LANGS.find((l) => l.id === main.src)!.flag} ${LANGS.find((l) => l.id === main.src)!.label}${main.foilOnly ? ' · foil' : ''} · ${main.n} en vente`}
                      </span>
                    </div>
                    {hasLang && (
                      <table className="lang-table">
                        <thead><tr><th>Langue</th><th>Prix</th><th>Dès</th><th>Foil</th><th>Offres</th></tr></thead>
                        <tbody>
                          {LANGS.map((l) => {
                            const n = lp[l.id], f = lp[l.id + 'F']
                            return (
                              <tr key={l.id} className={l.id === lang ? 'on' : ''} onClick={() => setLang(l.id)} title="Utiliser cette langue comme référence">
                                <td>{l.flag} {l.label}</td>
                                <td><b>{n ? eur(n[1]) : '—'}</b></td>
                                <td>{n ? eur(n[0]) : '—'}</td>
                                <td>{f ? eur(f[1]) : '—'}</td>
                                <td className="muted">{(n?.[2] ?? 0) + (f?.[2] ?? 0) || '—'}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                    <p className="muted small">Prix CardTrader (Near Mint, médiane des 3 moins chères). Touche une langue pour en faire ta référence dans toute l'app.</p>
                    {p && (
                      <div className="cm-line small">
                        <span>Cardmarket toutes langues : tendance <b>{eur(unitPrice(p))}</b> · 30 j {eur(p.avg30)} · foil {eur(unitPrice(p, true))}</span>
                      </div>
                    )}
                  </>
                )
              })()}
              <a className="btn ghost small" href={cardmarketUrl(card)} target="_blank" rel="noreferrer">Voir sur Cardmarket ↗</a>
            </section>

            <section className="box">
              <h3>Ma collection</h3>
              <div className="qty-row">
                <span>Normale</span>
                <button className="btn round" onClick={() => addOwned(card.id, -1)}>−</button>
                <b>{owned?.qty ?? 0}</b>
                <button className="btn round" onClick={() => addOwned(card.id, 1)}>+</button>
              </div>
              <div className="qty-row">
                <span>Foil</span>
                <button className="btn round" onClick={() => addOwned(card.id, -1, true)}>−</button>
                <b>{owned?.foil ?? 0}</b>
                <button className="btn round" onClick={() => addOwned(card.id, 1, true)}>+</button>
              </div>
            </section>

            <section className="box">
              <h3>Liste de souhaits</h3>
              {wished ? (
                <div className="qty-row">
                  <span>♥ Voulue</span>
                  <button className="btn round" onClick={() => setWishQty(card.id, wished.qty - 1)}>−</button>
                  <b>{wished.qty}</b>
                  <button className="btn round" onClick={() => setWishQty(card.id, wished.qty + 1)}>+</button>
                </div>
              ) : (
                <button className="btn ghost small" onClick={async () => { await addWish(card.id); setMsg('Ajoutée à ta liste de souhaits ♥') }}>♡ Ajouter à ma liste de souhaits</button>
              )}
            </section>

            {decks.length > 0 && (
              <section className="box">
                <h3>Ajouter à un deck</h3>
                <div className="variants">
                  {decks.slice(0, 6).map((d) => <button key={d.id} className="chip" onClick={() => addToDeck(d.id)}>+ {d.name}</button>)}
                </div>
              </section>
            )}
            {msg && <p className="toast-inline">{msg}</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
