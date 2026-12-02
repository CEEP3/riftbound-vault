import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CardModal } from '../components/CardModal'
import { CardGrid, CardImg, DomainPips, FilterBar, defaultFilters, useFilteredCards, useOwned, type Filters } from '../components/common'
import { baseName, eur, unitPrice, useData } from '../lib/data'
import { addWish, db } from '../lib/db'
import { RULES, canInclude, championTag, deckToText, mainCount, validateDeck, zoneCount } from '../lib/rules'
import { DOMAIN_FR, TYPE_FR, type Card, type Deck, type DeckZone } from '../lib/types'

const ZONE_LABEL: Record<DeckZone, string> = { main: 'Deck principal', battlefields: 'Champs de bataille', runes: 'Runes', side: 'Réserve' }

export default function DeckEditor() {
  const { id } = useParams()
  const deck = useLiveQuery(() => db.decks.get(id!), [id])
  if (deck === undefined) return <div className="page"><p className="muted">Chargement…</p></div>
  return <Editor key={deck.id} deck={deck} />
}

function Editor({ deck }: { deck: Deck }) {
  const { cards, byId, prices, isUpcoming } = useData()
  const owned = useOwned()
  const nav = useNavigate()
  const [tab, setTab] = useState<'list' | 'add' | 'stats'>(deck.legendId ? 'list' : 'add')
  const [f, setF] = useState<Filters>({ ...defaultFilters, variants: false })
  const [addZone, setAddZone] = useState<'main' | 'side'>('main')
  const [info, setInfo] = useState<Card | null>(null)
  const [msg, setMsg] = useState('')
  const legend = deck.legendId ? byId.get(deck.legendId) ?? null : null
  const champion = deck.championId ? byId.get(deck.championId) ?? null : null
  const issues = validateDeck(deck, byId)

  const save = (patch: Partial<Deck> | ((d: Deck) => void)) => {
    const d: Deck = structuredClone(deck)
    if (typeof patch === 'function') patch(d)
    else Object.assign(d, patch)
    d.updatedAt = Date.now()
    return db.decks.put(d)
  }
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500) }

  function add(card: Card, zone?: DeckZone) {
    if (card.type === 'Legend') { save({ legendId: card.id, championId: null }); setTab('list'); return }
    if (!legend) { flash('Choisis d’abord une légende'); return }
    if (card.super === 'Champion' && card.type === 'Unit' && !deck.championId && card.tags.includes(championTag(legend)!)) {
      save({ championId: card.id }); flash(`${card.name} est ton champion`); return
    }
    const z: DeckZone = zone ?? (card.type === 'Rune' ? 'runes' : card.type === 'Battlefield' ? 'battlefields' : addZone)
    const why = canInclude(card, legend, z)
    if (why) { flash('⚠ ' + why); return }
    save((d) => { d.zones[z][card.id] = (d.zones[z][card.id] ?? 0) + 1 })
    flash(`+1 ${card.name}`)
  }
  function remove(cardId: string, zone: DeckZone) {
    save((d) => { const n = (d.zones[zone][cardId] ?? 0) - 1; if (n <= 0) delete d.zones[zone][cardId]; else d.zones[zone][cardId] = n })
  }

  // Cartes proposées : légendes si aucune légende, sinon cartes légales pour la légende
  const pool = useMemo(() => {
    if (!legend) return cards.filter((c) => c.type === 'Legend')
    return cards.filter((c) => c.type !== 'Legend' && !canInclude(c, legend, c.type === 'Rune' ? 'runes' : c.type === 'Battlefield' ? 'battlefields' : 'main'))
  }, [cards, legend])
  const filtered = useFilteredCards(f, pool)

  // Possession / coût pour compléter (toutes variantes d'un même nom comptent)
  const need = useMemo(() => {
    const needByName = new Map<string, { card: Card; n: number }>()
    const push = (id: string, n: number) => { const c = byId.get(id); if (!c) return; const k = c.type + '|' + baseName(c.name); const cur = needByName.get(k); needByName.set(k, { card: cur?.card ?? c, n: (cur?.n ?? 0) + n }) }
    if (deck.legendId) push(deck.legendId, 1)
    if (deck.championId) push(deck.championId, 1)
    for (const z of ['main', 'runes', 'battlefields', 'side'] as DeckZone[]) for (const [cid, n] of Object.entries(deck.zones[z])) push(cid, n)
    const haveByName = new Map<string, number>()
    for (const o of owned.values()) { const c = byId.get(o.cardId); if (c) { const k = c.type + '|' + baseName(c.name); haveByName.set(k, (haveByName.get(k) ?? 0) + o.qty + o.foil) } }
    const cheapest = new Map<string, number>()
    for (const c of cards) { const p = unitPrice(prices[c.id]); if (p == null) continue; const k = c.type + '|' + baseName(c.name); if (!cheapest.has(k) || p < cheapest.get(k)!) cheapest.set(k, p) }
    const missing: { card: Card; n: number; price: number | null }[] = []
    let deckValue = 0, missingCost = 0, total = 0, have = 0
    for (const [k, { card, n }] of needByName) {
      const h = Math.min(n, haveByName.get(k) ?? 0)
      const p = cheapest.get(k) ?? null
      total += n; have += h
      deckValue += (p ?? 0) * n
      if (h < n) { missing.push({ card, n: n - h, price: p }); missingCost += (p ?? 0) * (n - h) }
    }
    return { missing: missing.sort((a, b) => (b.price ?? 0) * b.n - (a.price ?? 0) * a.n), deckValue, missingCost, total, have, haveByName }
  }, [deck, owned, byId, cards, prices])

  const stats = useMemo(() => {
    const curve = new Array(9).fill(0)
    const types: Record<string, number> = {}
    const doms: Record<string, number> = {}
    const all = Object.entries(deck.zones.main).concat(deck.championId ? [[deck.championId, 1]] : [])
    for (const [cid, n] of all) {
      const c = byId.get(cid); if (!c) continue
      if (c.energy != null) curve[Math.min(8, c.energy)] += n
      types[c.type] = (types[c.type] ?? 0) + n
      for (const d of c.domains) doms[d] = (doms[d] ?? 0) + n
    }
    return { curve, types, doms, max: Math.max(1, ...curve) }
  }, [deck, byId])

  const zoneRows = (zone: DeckZone) => {
    const entries = Object.entries(deck.zones[zone]).map(([cid, n]) => ({ c: byId.get(cid), n, cid }))
    entries.sort((a, b) => (a.c?.type ?? '').localeCompare(b.c?.type ?? '') || (a.c?.energy ?? 0) - (b.c?.energy ?? 0) || (a.c?.name ?? '').localeCompare(b.c?.name ?? ''))
    return entries.map(({ c, n, cid }) => {
      const have = c ? need.haveByName.get(c.type + '|' + baseName(c.name)) ?? 0 : 0
      return (
        <div key={cid} className="deck-row">
          <span className="cost">{c?.energy ?? '·'}</span>
          <button className="deck-row-name" onClick={() => c && setInfo(c)}>
            {c?.name ?? cid} {c && isUpcoming(c) && <span className="badge new">À venir</span>}
            {c && <DomainPips domains={c.domains} />}
          </button>
          <span className={'own ' + (have >= n ? 'ok' : 'ko')} title="Exemplaires possédés">{Math.min(have, 99)}/{n}</span>
          <button className="btn round" onClick={() => remove(cid, zone)}>−</button>
          <b>{n}</b>
          <button className="btn round" onClick={() => c && add(c, zone)}>+</button>
        </div>
      )
    })
  }

  const runeChoices = legend ? cards.filter((c) => c.type === 'Rune' && !c.alt && legend.domains.includes(c.domains[0])) : []
  const runeChoicesUnique = [...new Map(runeChoices.map((c) => [baseName(c.name), c])).values()]

  return (
    <div className="page">
      <header className="page-head deck-head">
        <input className="deck-name" value={deck.name} onChange={(e) => save({ name: e.target.value })} aria-label="Nom du deck" />
        <div className="actions">
          <button className="btn ghost small" onClick={async () => { await navigator.clipboard.writeText(deckToText(deck, byId)); flash('Liste copiée') }}>Copier la liste</button>
          <button className="btn ghost small" onClick={async () => { const c = structuredClone(deck); c.id = crypto.randomUUID(); c.name += ' (copie)'; c.updatedAt = Date.now(); await db.decks.put(c); nav('/decks/' + c.id) }}>Dupliquer</button>
          <button className="btn ghost small danger" onClick={async () => { if (confirm('Supprimer ce deck ?')) { await db.decks.delete(deck.id); nav('/decks') } }}>Supprimer</button>
        </div>
      </header>

      <div className="deck-top">
        <div className="deck-slot" onClick={() => legend && setInfo(legend)}>
          {legend ? <CardImg card={legend} w={240} /> : <div className="card-img placeholder"><span>Légende</span></div>}
          <span className="small">Légende</span>
        </div>
        <div className="deck-slot" onClick={() => champion && setInfo(champion)}>
          {champion ? <CardImg card={champion} w={240} /> : <div className="card-img placeholder"><span>Champion {championTag(legend) ?? ''}</span></div>}
          <span className="small">Champion {champion && <button className="link" onClick={(e) => { e.stopPropagation(); save({ championId: null }) }}>retirer</button>}</span>
        </div>
        <div className="deck-summary">
          <div className="counts">
            <span className={mainCount(deck) >= RULES.mainMin ? 'ok-text' : ''}>Deck {mainCount(deck)}/{RULES.mainMin}</span>
            <span className={zoneCount(deck.zones.runes) === RULES.runes ? 'ok-text' : ''}>Runes {zoneCount(deck.zones.runes)}/{RULES.runes}</span>
            <span className={zoneCount(deck.zones.battlefields) === RULES.battlefields ? 'ok-text' : ''}>Champs {zoneCount(deck.zones.battlefields)}/{RULES.battlefields}</span>
            <span>Réserve {zoneCount(deck.zones.side)}</span>
          </div>
          <div className="counts">
            <span>Valeur {eur(need.deckValue)}</span>
            <span>Possédé {need.have}/{need.total}</span>
            {need.missingCost > 0 && <span className="warn-text">Manque {eur(need.missingCost)}</span>}
          </div>
          {legend && <DomainPips domains={legend.domains} />}
          {issues.length === 0 ? <p className="ok-text small">Deck légal ✓</p> : (
            <ul className="issues">{issues.slice(0, 6).map((i, k) => <li key={k} className={i.level}>{i.msg}</li>)}</ul>
          )}
        </div>
      </div>

      <nav className="tabs">
        <button className={tab === 'list' ? 'on' : ''} onClick={() => setTab('list')}>Liste</button>
        <button className={tab === 'add' ? 'on' : ''} onClick={() => setTab('add')}>{legend ? 'Ajouter des cartes' : 'Choisir une légende'}</button>
        <button className={tab === 'stats' ? 'on' : ''} onClick={() => setTab('stats')}>Stats & achats</button>
      </nav>
      {msg && <div className="toast">{msg}</div>}

      {tab === 'list' && (
        <div>
          {(['main', 'battlefields', 'runes', 'side'] as DeckZone[]).map((z) => (
            <section key={z} className="box">
              <h3>{ZONE_LABEL[z]} <span className="muted">({zoneCount(deck.zones[z])})</span></h3>
              {zoneRows(z)}
              {z === 'runes' && legend && (
                <div className="variants">
                  {runeChoicesUnique.map((r) => <button key={r.id} className="chip" onClick={() => add(r, 'runes')}>+ {DOMAIN_FR[r.domains[0]] ?? r.name}</button>)}
                  <button className="chip" onClick={() => save((d) => {
                    d.zones.runes = {}
                    const [a, b] = runeChoicesUnique
                    if (a) d.zones.runes[a.id] = b ? 6 : 12
                    if (b) d.zones.runes[b.id] = 6
                  })}>Répartir 6 / 6</button>
                </div>
              )}
              {zoneCount(deck.zones[z]) === 0 && z !== 'runes' && <p className="muted small">Vide — onglet « Ajouter des cartes ».</p>}
            </section>
          ))}
          <section className="box">
            <h3>Notes</h3>
            <textarea rows={3} value={deck.notes} onChange={(e) => save({ notes: e.target.value })} placeholder="Plan de jeu, mulligan, cartes à tester…" />
          </section>
        </div>
      )}

      {tab === 'add' && (
        <div>
          {legend && (
            <div className="row gap">
              <span className="muted small">Toucher une carte = +1 dans :</span>
              <button className={'chip' + (addZone === 'main' ? ' on' : '')} onClick={() => setAddZone('main')}>Deck</button>
              <button className={'chip' + (addZone === 'side' ? ' on' : '')} onClick={() => setAddZone('side')}>Réserve</button>
            </div>
          )}
          <FilterBar f={f} set={setF} compact hide={legend ? [] : ['type']} />
          <p className="muted small">{legend ? `${filtered.length} cartes jouables avec ${legend.name}${f.upcoming !== 'hide' ? ' (cartes à venir incluses)' : ''}.` : 'Choisis la légende qui définit tes 2 domaines.'}</p>
          <CardGrid cards={filtered} onPick={(c) => add(c)} overlay={(c) => {
            const n = c.id === deck.championId ? 1 : (deck.zones.main[c.id] ?? 0) + (deck.zones.side[c.id] ?? 0) + (deck.zones.runes[c.id] ?? 0) + (deck.zones.battlefields[c.id] ?? 0)
            return <>
              {n > 0 && <span className="in-deck">{n}</span>}
              <span className="info-btn" role="button" onClick={(e) => { e.stopPropagation(); setInfo(c) }}>i</span>
            </>
          }} />
        </div>
      )}

      {tab === 'stats' && (
        <div>
          <section className="box">
            <h3>Courbe d'énergie</h3>
            <div className="curve">
              {stats.curve.map((n, i) => (
                <div key={i} className="curve-col"><span>{n || ''}</span><i style={{ height: `${(n / stats.max) * 100}%` }} /><b>{i === 8 ? '8+' : i}</b></div>
              ))}
            </div>
          </section>
          <section className="box">
            <h3>Répartition</h3>
            <p>{Object.entries(stats.types).map(([t, n]) => `${TYPE_FR[t] ?? t} ${n}`).join(' · ') || '—'}</p>
            <p>{Object.entries(stats.doms).map(([d, n]) => `${DOMAIN_FR[d] ?? d} ${n}`).join(' · ')}</p>
          </section>
          <section className="box">
            <h3>Cartes manquantes ({need.missing.reduce((s, m) => s + m.n, 0)}) · {eur(need.missingCost)}</h3>
            {need.missing.length === 0 && <p className="ok-text">Tu possèdes toutes les cartes de ce deck !</p>}
            {need.missing.map(({ card, n, price }) => (
              <div key={card.id} className="list-row slim">
                <span>{n}× {card.name.replace(/\s*\([^)]*\)$/, '')}</span>
                <span className="row">
                  <span className="muted small">{eur(price)} / u</span>
                  <button className="btn ghost small" title="Ajouter à ma liste de souhaits" onClick={async () => { await addWish(card.id, n, deck.name); flash(`♥ ${card.name} ajoutée à ta liste de souhaits`) }}>♡</button>
                </span>
              </div>
            ))}
            {need.missing.length > 0 && (
              <button className="btn small" onClick={async () => {
                for (const m of need.missing) {
                  const cur = await db.wishlist.get(m.card.id)
                  const already = cur?.qty ?? 0
                  if (already < m.n) await addWish(m.card.id, m.n - already, deck.name)
                }
                flash('♥ Cartes manquantes ajoutées à ta liste de souhaits')
              }}>♥ Ajouter les manquantes à ma liste de souhaits</button>
            )}
            {need.missing.length > 0 && (
              <button className="btn ghost small" onClick={async () => {
                await navigator.clipboard.writeText(need.missing.map((m) => `${m.n} ${m.card.name.replace(/\s*\([^)]*\)$/, '')}`).join('\n'))
                flash('Liste d’achat copiée (format Cardmarket « Wants »)')
              }}>Copier la liste d'achat</button>
            )}
            <p className="muted small">Prix = version la moins chère (tendance Cardmarket), toutes variantes confondues.</p>
          </section>
        </div>
      )}

      {info && <CardModal card={info} onClose={() => setInfo(null)} />}
    </div>
  )
}
