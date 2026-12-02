import { useState } from 'react'
import { CardModal } from '../components/CardModal'
import { CardGrid, FilterBar, defaultFilters, useFilteredCards, type Filters } from '../components/common'
import { useData } from '../lib/data'
import type { Card } from '../lib/types'

export default function Catalog() {
  const [f, setF] = useState<Filters>(() => {
    try { return { ...defaultFilters, ...JSON.parse(sessionStorage.getItem('rb-filters') ?? '{}') } } catch { return defaultFilters }
  })
  const save = (nf: Filters) => { setF(nf); try { sessionStorage.setItem('rb-filters', JSON.stringify(nf)) } catch { /* ignore */ } }
  const [pick, setPick] = useState<Card | null>(null)
  const list = useFilteredCards(f)
  const { cards } = useData()
  return (
    <div className="page">
      <header className="page-head">
        <h1>Catalogue</h1>
        <span className="muted">{list.length} / {cards.length} cartes</span>
      </header>
      <FilterBar f={f} set={save} compact />
      <CardGrid cards={list} onPick={setPick} />
      {pick && <CardModal card={pick} onClose={() => setPick(null)} />}
    </div>
  )
}
