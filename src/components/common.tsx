import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState, type ReactNode } from 'react'
import { LANGS, baseName, eur, normalize, thumb, useData } from '../lib/data'
import { db } from '../lib/db'
import { CARD_TYPES, DOMAINS, DOMAIN_FR, RARITIES, RARITY_FR, TYPE_FR, type Card, type OwnedEntry } from '../lib/types'

export function useOwned() {
  const list = useLiveQuery(() => db.owned.toArray(), [], [] as OwnedEntry[])
  return useMemo(() => new Map(list.map((o) => [o.cardId, o])), [list])
}

export function CardImg({ card, w = 320, className = '' }: { card: Card; w?: number; className?: string }) {
  const [src, setSrc] = useState(thumb(card.img, w))
  const [failed, setFailed] = useState(false)
  if (failed) return <div className={'card-img placeholder ' + className}><span>{card.name}</span></div>
  return (
    <img
      className={'card-img ' + (card.orientation === 'landscape' ? 'landscape ' : '') + className}
      src={src}
      alt={card.name}
      loading="lazy"
      decoding="async"
      onError={() => (src !== card.img ? setSrc(card.img) : setFailed(true))}
    />
  )
}

export function DomainPips({ domains }: { domains: string[] }) {
  return (
    <span className="pips">
      {domains.map((d) => <i key={d} className={'pip d-' + d} title={DOMAIN_FR[d] ?? d} />)}
    </span>
  )
}

export function Badge({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <span className={'badge ' + tone}>{children}</span>
}

export interface Filters {
  q: string
  set: string
  type: string
  domain: string
  rarity: string
  owned: '' | 'owned' | 'missing'
  variants: boolean
  upcoming: '' | 'only' | 'hide'
  sort: 'set' | 'name' | 'price' | 'energy'
}
export const defaultFilters: Filters = { q: '', set: '', type: '', domain: '', rarity: '', owned: '', variants: true, upcoming: '', sort: 'set' }

export function useFilteredCards(f: Filters, base?: Card[]) {
  const { cards, price, isUpcoming } = useData()
  const owned = useOwned()
  return useMemo(() => {
    const q = normalize(f.q)
    let out = (base ?? cards).filter((c) => {
      if (f.set && c.set !== f.set) return false
      if (f.type && c.type !== f.type) return false
      if (f.domain && !c.domains.includes(f.domain)) return false
      if (f.rarity && c.rarity !== f.rarity) return false
      if (!f.variants && (c.alt || c.over || c.sig)) return false
      if (f.owned === 'owned' && !owned.has(c.id)) return false
      if (f.owned === 'missing' && owned.has(c.id)) return false
      if (f.upcoming === 'only' && !isUpcoming(c)) return false
      if (f.upcoming === 'hide' && isUpcoming(c)) return false
      if (q && !normalize(`${c.name} ${c.text} ${c.tags.join(' ')} ${c.set} ${c.num}`).includes(q)) return false
      return true
    })
    if (f.sort === 'name') out = [...out].sort((a, b) => a.name.localeCompare(b.name))
    if (f.sort === 'price') out = [...out].sort((a, b) => (price(b.id) ?? -1) - (price(a.id) ?? -1))
    if (f.sort === 'energy') out = [...out].sort((a, b) => (a.energy ?? 99) - (b.energy ?? 99) || a.name.localeCompare(b.name))
    return out
  }, [cards, base, f, owned, price, isUpcoming])
}

export function FilterBar({ f, set, compact = false, hide = [] }: { f: Filters; set: (f: Filters) => void; compact?: boolean; hide?: (keyof Filters)[] }) {
  const { sets } = useData()
  const [open, setOpen] = useState(!compact)
  const up = (patch: Partial<Filters>) => set({ ...f, ...patch })
  const active = (['set', 'type', 'domain', 'rarity', 'owned', 'upcoming'] as const).filter((k) => f[k]).length + (f.variants ? 0 : 1)
  return (
    <div className="filters">
      <div className="row">
        <input className="search" type="search" placeholder="Nom, texte, tag, n°…" value={f.q} onChange={(e) => up({ q: e.target.value })} />
        <button className="btn ghost" onClick={() => setOpen(!open)}>Filtres{active ? ` (${active})` : ''}</button>
      </div>
      {open && (
        <div className="filter-grid">
          {!hide.includes('set') && (
            <select value={f.set} onChange={(e) => up({ set: e.target.value })}>
              <option value="">Tous les sets</option>
              {sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          {!hide.includes('type') && (
            <select value={f.type} onChange={(e) => up({ type: e.target.value })}>
              <option value="">Tous les types</option>
              {CARD_TYPES.map((t) => <option key={t} value={t}>{TYPE_FR[t]}</option>)}
            </select>
          )}
          <select value={f.domain} onChange={(e) => up({ domain: e.target.value })}>
            <option value="">Tous les domaines</option>
            {[...DOMAINS, 'Colorless'].map((d) => <option key={d} value={d}>{DOMAIN_FR[d] ?? 'Incolore'}</option>)}
          </select>
          <select value={f.rarity} onChange={(e) => up({ rarity: e.target.value })}>
            <option value="">Toutes raretés</option>
            {RARITIES.map((r) => <option key={r} value={r}>{RARITY_FR[r]}</option>)}
          </select>
          <select value={f.owned} onChange={(e) => up({ owned: e.target.value as Filters['owned'] })}>
            <option value="">Possédées ou non</option>
            <option value="owned">Possédées</option>
            <option value="missing">Manquantes</option>
          </select>
          <select value={f.upcoming} onChange={(e) => up({ upcoming: e.target.value as Filters['upcoming'] })}>
            <option value="">Sorties + à venir</option>
            <option value="hide">Déjà sorties</option>
            <option value="only">À venir (spoilers)</option>
          </select>
          <select value={f.sort} onChange={(e) => up({ sort: e.target.value as Filters['sort'] })}>
            <option value="set">Tri : set / numéro</option>
            <option value="name">Tri : nom</option>
            <option value="price">Tri : prix décroissant</option>
            <option value="energy">Tri : coût</option>
          </select>
          <label className="check"><input type="checkbox" checked={f.variants} onChange={(e) => up({ variants: e.target.checked })} /> Variantes (alt, signées…)</label>
          {active > 0 && <button className="btn ghost small" onClick={() => set({ ...defaultFilters, q: f.q, sort: f.sort })}>Réinitialiser</button>}
        </div>
      )}
    </div>
  )
}

export function CardGrid({ cards, onPick, limitStep = 60, overlay }: { cards: Card[]; onPick: (c: Card) => void; limitStep?: number; overlay?: (c: Card) => ReactNode }) {
  const [limit, setLimit] = useState(limitStep)
  const owned = useOwned()
  const { priceInfo, isUpcoming } = useData()
  return (
    <>
      <div className="grid">
        {cards.slice(0, limit).map((c) => {
          const o = owned.get(c.id)
          const pi = priceInfo(c.id)
          const p = pi.v
          return (
            <button key={c.id} className={'tile' + (o ? ' owned' : '')} onClick={() => onPick(c)}>
              <CardImg card={c} />
              <div className="tile-info">
                <span className="tile-price" title={pi.src === 'cm' ? 'Cardmarket toutes langues (pas d\u2019offre dans ta langue)' : undefined}>{eur(p)}{pi.src === 'cm' && p != null ? '*' : ''}</span>
                {o && <span className="tile-qty">×{o.qty + o.foil}</span>}
                {isUpcoming(c) && <span className="tile-new">À venir</span>}
              </div>
              {overlay?.(c)}
            </button>
          )
        })}
      </div>
      {cards.length > limit && <button className="btn wide" onClick={() => setLimit(limit + limitStep * 2)}>Afficher plus ({cards.length - limit} restantes)</button>}
      {cards.length === 0 && <p className="empty">Aucune carte ne correspond.</p>}
    </>
  )
}

export function variantLabel(c: Card) {
  const m = c.name.match(/\(([^)]*)\)\s*$/)
  return m ? m[1] : c.sig ? 'Signée' : c.alt ? 'Alt' : 'Standard'
}

export function useVariants(card: Card | null) {
  const { cards } = useData()
  return useMemo(() => (card ? cards.filter((c) => baseName(c.name) === baseName(card.name) && c.type === card.type) : []), [card, cards])
}

/** Texte de carte avec les icônes du jeu (:rb_might:, :rb_energy_2:, :rb_rune_fury:…) */
export function CardText({ text }: { text: string }) {
  const parts = text.split(/(:rb_[a-z_0-9]+:)/g)
  return (
    <p className="card-text">
      {parts.map((t, i) => {
        const m = t.match(/^:rb_([a-z_0-9]+):$/)
        if (!m) return t
        const k = m[1]
        if (k.startsWith('energy_')) return <span key={i} className="ic energy" title="Énergie">{k.slice(7)}</span>
        if (k === 'might') return <span key={i} className="ic" title="Force">⚔</span>
        if (k === 'exhaust') return <span key={i} className="ic" title="Épuiser">↷</span>
        if (k.startsWith('rune_')) {
          const d = k.slice(5)
          const dom = d.charAt(0).toUpperCase() + d.slice(1)
          return <i key={i} className={'pip ' + (d === 'rainbow' ? 'rainbow' : 'd-' + dom)} title={d === 'rainbow' ? 'Rune de n’importe quel domaine' : DOMAIN_FR[dom]} />
        }
        return t
      })}
    </p>
  )
}

/** Choix de la langue de référence pour les prix */
export function LangSwitch() {
  const { lang, setLang } = useData()
  return (
    <div className="lang-switch" role="group" aria-label="Langue des prix">
      <span className="muted small">Prix des cartes :</span>
      {LANGS.map((l) => (
        <button key={l.id} className={'chip' + (l.id === lang ? ' on' : '')} onClick={() => setLang(l.id)} title={l.label}>{l.flag} {l.id.toUpperCase()}</button>
      ))}
    </div>
  )
}
