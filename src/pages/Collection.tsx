import { useMemo, useRef, useState } from 'react'
import { CardModal } from '../components/CardModal'
import { CardImg, FilterBar, defaultFilters, useFilteredCards, useOwned, type Filters } from '../components/common'
import { eur, unitPrice, useData } from '../lib/data'
import { parseCollectionText, type ImportLine } from '../lib/collectionImport'
import { addOwned, download, exportBackup, importBackup } from '../lib/db'
import type { Card } from '../lib/types'

export default function Collection() {
  const { cards, sets, prices, byId } = useData()
  const owned = useOwned()
  const [f, setF] = useState<Filters>({ ...defaultFilters, owned: 'owned', sort: 'price' })
  const [pick, setPick] = useState<Card | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const list = useFilteredCards(f)
  const [limit, setLimit] = useState(100)
  const [showText, setShowText] = useState(false)
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<{ found: ImportLine[]; unknown: string[] } | null>(null)

  async function confirmImport() {
    if (!preview) return
    for (const l of preview.found) await addOwned(l.card.id, l.qty, l.foil)
    const n = preview.found.reduce((s, l) => s + l.qty, 0)
    setMsg(`${n} carte(s) ajoutée(s) à ta collection.` + (preview.unknown.length ? ` ${preview.unknown.length} ligne(s) ignorée(s).` : ''))
    setPreview(null); setText(''); setShowText(false)
  }

  const stats = useMemo(() => {
    let total = 0, copies = 0, unpriced = 0
    for (const o of owned.values()) {
      const p = prices[o.cardId]
      copies += o.qty + o.foil
      const n = unitPrice(p), fo = unitPrice(p, true) ?? n
      if (n == null) unpriced++
      total += (n ?? 0) * o.qty + (fo ?? 0) * o.foil
    }
    const perSet = sets.map((s) => {
      const inSet = cards.filter((c) => c.set === s.id && !c.alt && !c.over && !c.sig && c.super !== 'Token')
      const have = inSet.filter((c) => owned.has(c.id)).length
      let value = 0
      for (const o of owned.values()) if (byId.get(o.cardId)?.set === s.id) value += (unitPrice(prices[o.cardId]) ?? 0) * (o.qty + o.foil)
      return { set: s, have, total: inSet.length, value }
    }).filter((s) => s.total > 0)
    return { total, copies, unique: owned.size, unpriced, perSet }
  }, [owned, prices, sets, cards, byId])

  function exportCsv() {
    const rows = [['set', 'numero', 'nom', 'type', 'rarete', 'quantite', 'foil', 'prix_tendance_eur', 'valeur_eur']]
    for (const o of owned.values()) {
      const c = byId.get(o.cardId); if (!c) continue
      const p = unitPrice(prices[c.id])
      rows.push([c.set, String(c.num), c.name, c.type, c.rarity, String(o.qty), String(o.foil), p?.toFixed(2) ?? '', ((p ?? 0) * (o.qty + o.foil)).toFixed(2)])
    }
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(';')).join('\n')
    download(new Blob(['﻿' + csv], { type: 'text/csv' }), 'collection-riftbound.csv')
  }

  return (
    <div className="page">
      <header className="page-head"><h1>Ma collection</h1></header>
      <div className="stats">
        <div className="stat big"><b>{eur(stats.total)}</b><span>Valeur estimée</span></div>
        <div className="stat"><b>{stats.copies}</b><span>Cartes</span></div>
        <div className="stat"><b>{stats.unique}</b><span>Uniques</span></div>
      </div>
      {stats.unpriced > 0 && <p className="muted small">{stats.unpriced} carte(s) sans prix connu ne sont pas comptées.</p>}

      <section className="box">
        <h3>Progression par set</h3>
        {stats.perSet.map(({ set, have, total, value }) => (
          <div key={set.id} className="progress-row" onClick={() => setF({ ...f, set: set.id, owned: '' , sort: 'set'})}>
            <span className="pr-name">{set.name}</span>
            <div className="bar"><i style={{ width: `${(have / total) * 100}%` }} /></div>
            <span className="pr-num">{have}/{total}</span>
            <span className="pr-val">{eur(value)}</span>
          </div>
        ))}
        <p className="muted small">Progression calculée sur les versions standard (hors variantes). Touche un set pour voir ce qu'il te manque.</p>
      </section>

      <div className="actions">
        <button className="btn ghost small" onClick={async () => download(await exportBackup(), `riftbound-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`)}>Sauvegarder (JSON)</button>
        <button className="btn ghost small" onClick={() => fileRef.current?.click()}>Restaurer / fusionner</button>
        <button className="btn small" onClick={() => setShowText(!showText)}>+ Ajouter en texte</button>
        <button className="btn ghost small" onClick={exportCsv}>Exporter CSV</button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={async (e) => {
          const file = e.target.files?.[0]; if (!file) return
          try { await importBackup(file, 'merge'); setMsg('Sauvegarde importée (fusionnée).') } catch (err) { setMsg('Erreur : ' + (err as Error).message) }
          e.target.value = ''
        }} />
      </div>
      {msg && <p className="toast-inline">{msg}</p>}
      {showText && (
        <section className="box">
          <h3>Ajouter des cartes en texte</h3>
          <p className="muted small">Une carte par ligne : quantité (facultative), puis le nom ou le code set + numéro. Ajoute « foil » si besoin.</p>
          <textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setPreview(null) }}
            placeholder={'3 Jinx - Loose Cannon\nOGN 42\n2 Bewitching Spirit foil\n1 UNL-121/219'} />
          {!preview ? (
            <button className="btn" disabled={!text.trim()} onClick={() => setPreview(parseCollectionText(text, cards))}>Vérifier</button>
          ) : (
            <>
              {preview.found.map((l, i) => (
                <div key={i} className="list-row slim">
                  <span>{l.qty}× {l.card.name}{l.foil ? ' · foil' : ''} <span className="muted small">{l.card.set} {l.card.num}</span></span>
                  <span className="muted small">{eur(unitPrice(prices[l.card.id], l.foil))}</span>
                </div>
              ))}
              {preview.unknown.map((u, i) => <div key={'u' + i} className="list-row slim warn-text"><span>Non reconnue : {u}</span></div>)}
              <div className="actions">
                <button className="btn" disabled={!preview.found.length} onClick={confirmImport}>Ajouter {preview.found.reduce((s, l) => s + l.qty, 0)} carte(s) à ma collection</button>
                <button className="btn ghost small" onClick={() => setPreview(null)}>Modifier</button>
              </div>
            </>
          )}
        </section>
      )}

      <FilterBar f={f} set={setF} compact />
      <div className="list">
        {list.slice(0, limit).map((c) => {
          const o = owned.get(c.id)
          const p = unitPrice(prices[c.id])
          return (
            <div key={c.id} className="list-row">
              <button className="list-thumb" onClick={() => setPick(c)}><CardImg card={c} w={120} /></button>
              <div className="list-main" onClick={() => setPick(c)}>
                <b>{c.name}</b>
                <span className="muted small">{c.set} {c.num} · {eur(p)} / u</span>
              </div>
              <div className="qty-mini">
                <button className="btn round" onClick={() => addOwned(c.id, -1)}>−</button>
                <b>{o ? o.qty + o.foil : 0}</b>
                <button className="btn round" onClick={() => addOwned(c.id, 1)}>+</button>
              </div>
            </div>
          )
        })}
        {list.length > limit && <button className="btn wide ghost" onClick={() => setLimit(limit + 200)}>Afficher plus ({list.length - limit})</button>}
        {list.length === 0 && <p className="empty">Rien ici pour l'instant. Scanne tes cartes ou ajoute-les depuis le catalogue.</p>}
      </div>
      {pick && <CardModal card={pick} onClose={() => setPick(null)} />}
    </div>
  )
}
