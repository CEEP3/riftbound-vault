import { useState } from 'react'
import { useData } from '../lib/data'
import { LangSwitch } from '../components/common'

// Annonces officielles (State of the Game, août 2026). À mettre à jour à chaque annonce.
// Dès que Riftcodex publie les cartes d'un set (spoilers), elles apparaissent
// automatiquement dans le catalogue avec le badge « À venir ».
export const ANNOUNCED = [
  { name: 'Legacy', when: '29 janvier 2027', date: '2027-01-29', note: 'Set 6. Premier set pensé pour le draft. Pre-Rift du 22 au 28 janvier, révélations dès la Convergence Fest (13–15 déc.).' },
  { name: 'The Reckoning', when: '30 avril 2027', date: '2027-04-30', note: 'Set 7. ~264 nouvelles cartes, 9 nouveaux champions (Aurelion Sol, Cho’Gath, Shyvana, Vayne, Zilean…).' },
  { name: 'Set 8', when: '3e trimestre 2027', date: '2027-07-01', note: 'Thème attendu : Bandle City. Nom pas encore annoncé.' },
  { name: 'Set 9', when: '4e trimestre 2027', date: '2027-10-01', note: 'Nom et contenu pas encore annoncés.' },
]

export default function Roadmap() {
  const { sets, cards, meta, liveAt, refreshLive, isUpcoming, langPrices, langPricesAt } = useData()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const today = new Date().toISOString().slice(0, 10)
  const known = new Set(sets.map((s) => s.name.toLowerCase()))
  const upcomingCount = cards.filter(isUpcoming).length

  return (
    <div className="page">
      <header className="page-head"><h1>Calendrier & données</h1></header>

      <section className="box">
        <h3>Sets parus</h3>
        <div className="timeline">
          {sets.map((s) => (
            <div key={s.id} className={'tl-item' + ((s.released ?? '') > today ? ' future' : '')}>
              <b>{s.name}</b> <span className="muted small">{s.id} · {s.count} cartes · {s.released ? new Date(s.released).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '?'}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="box">
        <h3>À venir</h3>
        <p className="muted small">{upcomingCount} carte(s) déjà révélée(s) pour des sets pas encore sortis. Elles sont dans le catalogue et le deck builder avec le badge « À venir ».</p>
        <div className="timeline">
          {ANNOUNCED.filter((a) => a.date >= today.slice(0, 7)).map((a) => (
            <div key={a.name} className="tl-item future">
              <b>{a.name}</b> <span className="badge new">{a.when}</span>
              {known.has(a.name.toLowerCase()) && <span className="badge">Cartes disponibles</span>}
              <p className="small">{a.note}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="box">
        <h3>Mise à jour des données</h3>
        <p className="small">
          Base de cartes : {cards.length} cartes{liveAt ? `, mise à jour en direct le ${new Date(liveAt).toLocaleString('fr-FR')}` : meta ? `, au ${new Date(meta.updatedAt).toLocaleDateString('fr-FR')}` : ''}.<br />
          Prix par langue (CardTrader) : {langPricesAt ? `relevés le ${new Date(langPricesAt).toLocaleDateString('fr-FR')}` : 'indisponibles'} ({Object.keys(langPrices).length} cartes).<br />
          Prix Cardmarket toutes langues (repli, marqués « * ») : {meta?.cmPricesAt ? `relevé du ${new Date(meta.cmPricesAt).toLocaleDateString('fr-FR')}` : 'inconnus'} ({meta?.priced ?? 0} cartes avec prix).
        </p>
        <LangSwitch />
        <button className="btn" disabled={busy} onClick={async () => {
          setBusy(true); setMsg('')
          try { setMsg(await refreshLive()) } catch (e) { setMsg('Échec : ' + (e as Error).message) } finally { setBusy(false) }
        }}>{busy ? 'Récupération…' : 'Chercher les nouvelles cartes (spoilers)'}</button>
        {msg && <p className="toast-inline">{msg}</p>}
      </section>

      <section className="box">
        <h3>Installer sur ton téléphone</h3>
        <p className="small">iPhone : Safari → Partager → « Sur l'écran d'accueil ». Android : Chrome → menu ⋮ → « Installer l'application ». Ta collection et tes decks restent sur l'appareil. Pense à faire une sauvegarde JSON depuis « Collection » de temps en temps.</p>
      </section>

      <p className="muted small disclaimer">
        Application non officielle, ni approuvée ni sponsorisée par Riot Games. Riftbound et League of Legends sont des marques de Riot Games, Inc.
        Données de cartes : Riftcodex. Prix : CardTrader (par langue) et guide des prix public de Cardmarket.
      </p>
    </div>
  )
}
