import { lazy, Suspense } from 'react'
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { DataProvider, useData } from './lib/data'
import Catalog from './pages/Catalog'

const Collection = lazy(() => import('./pages/Collection'))
const Scan = lazy(() => import('./pages/Scan'))
const Decks = lazy(() => import('./pages/Decks'))
const DeckEditor = lazy(() => import('./pages/DeckEditor'))
const Roadmap = lazy(() => import('./pages/Roadmap'))
const Wishlist = lazy(() => import('./pages/Wishlist'))

const NAV = [
  { to: '/', label: 'Cartes', icon: 'M4 5h10v14H4zM16 7h4v12h-4' },
  { to: '/collection', label: 'Collection', icon: 'M3 7h18v13H3zM6 4h12' },
  { to: '/scan', label: 'Scanner', icon: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8' },
  { to: '/decks', label: 'Decks', icon: 'M7 3h10v18H7zM3 6h2v12H3M19 6h2v12h-2' },
  { to: '/calendrier', label: 'Calendrier', icon: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5' },
]

function Shell() {
  const { loading, error } = useData()
  return (
    <div className="app">
      <nav className="nav">
        <span className="brand">◆ Rift Vault</span>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive || (n.to === '/decks' && location.hash.startsWith('#/souhaits')) ? 'on' : '')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={n.icon} /></svg>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
      <main>
        {loading ? <p className="page muted">Chargement des cartes…</p> : error ? <p className="page">Erreur de chargement : {error}</p> : (
          <Suspense fallback={<p className="page muted">Chargement…</p>}>
            <Routes>
              <Route path="/" element={<Catalog />} />
              <Route path="/collection" element={<Collection />} />
              <Route path="/scan" element={<Scan />} />
              <Route path="/decks" element={<Decks />} />
              <Route path="/decks/:id" element={<DeckEditor />} />
              <Route path="/calendrier" element={<Roadmap />} />
              <Route path="/souhaits" element={<Wishlist />} />
            </Routes>
          </Suspense>
        )}
      </main>
    </div>
  )
}

export default function App() {
  return (
    <DataProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </DataProvider>
  )
}
