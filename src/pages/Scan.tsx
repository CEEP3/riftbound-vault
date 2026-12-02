import { useEffect, useRef, useState } from 'react'
import type { Worker } from 'tesseract.js'
import { CardImg, variantLabel } from '../components/common'
import { eur, normalize, unitPrice, useData } from '../lib/data'
import { addOwned } from '../lib/db'
import { FP_H, FP_OFFSETS, FP_W, descriptor, loadIndex, rank, type FingerprintIndex } from '../lib/fingerprint'
import type { Card } from '../lib/types'

const RATIO = 744 / 1039 // largeur / hauteur d'une carte

interface Match { card: Card; score: number; byCode?: boolean }
interface Added { card: Card; foil: boolean; at: number }

// --- Empreintes visuelles (chargées une fois) ---
let indexPromise: Promise<FingerprintIndex> | null = null
function getIndex() {
  indexPromise ??= (async () => {
    const base = import.meta.env.BASE_URL + 'data/'
    const [meta, bin] = await Promise.all([
      fetch(base + 'fingerprints.json').then((r) => r.json()),
      fetch(base + 'fingerprints.bin').then((r) => r.arrayBuffer()),
    ])
    return loadIndex(bin, meta.ids)
  })()
  indexPromise.catch(() => { indexPromise = null })
  return indexPromise
}

// --- Lecture du numéro de collection (bonus : confirme la carte quand la photo est nette) ---
let workerPromise: Promise<Worker> | null = null
function getWorker() {
  workerPromise ??= import('tesseract.js').then(async ({ createWorker }) => {
    const w = await createWorker('eng')
    await w.setParameters({ tessedit_pageseg_mode: '6' as never })
    return w
  })
  workerPromise.catch(() => { workerPromise = null })
  return workerPromise
}

type Src = HTMLVideoElement | HTMLImageElement

// --- Retour visuel / sonore / vibration ---
let audio: AudioContext | null = null
function beep(freq: number, ms: number, delay = 0) {
  try {
    audio ??= new AudioContext()
    const o = audio.createOscillator(), g = audio.createGain()
    const t = audio.currentTime + delay / 1000
    o.frequency.value = freq; o.type = 'sine'
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000)
    o.connect(g).connect(audio.destination)
    o.start(t); o.stop(t + ms / 1000 + 0.02)
  } catch { /* son indisponible */ }
}
type Feedback = 'ok' | 'maybe' | 'added' | null
function signal(kind: Exclude<Feedback, null>) {
  try { navigator.vibrate?.(kind === 'maybe' ? [60, 60, 60] : kind === 'added' ? [40, 40, 120] : 120) } catch { /* pas de vibration (iPhone) */ }
  if (kind === 'ok') beep(880, 120)
  if (kind === 'maybe') beep(440, 160)
  if (kind === 'added') { beep(660, 90); beep(990, 140, 100) }
}
const canvas = () => document.createElement('canvas')

/** Empreintes de la zone (sx, sy, sw, sh) de la source, avec plusieurs recadrages */
function queriesFor(src: Src, srcW: number, srcH: number, sx: number, sy: number, sw: number, sh: number) {
  const c = canvas()
  c.width = FP_W; c.height = FP_H
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const out: Float32Array[] = []
  for (const [dx, dy, s] of FP_OFFSETS) {
    const cw = sw * s, ch = sh * s
    let x = sx + (sw - cw) / 2 + dx * sw, y = sy + (sh - ch) / 2 + dy * sh
    x = Math.max(0, Math.min(srcW - cw, x)); y = Math.max(0, Math.min(srcH - ch, y))
    ctx.drawImage(src, x, y, cw, ch, 0, 0, FP_W, FP_H)
    out.push(descriptor(ctx.getImageData(0, 0, FP_W, FP_H).data))
  }
  return out
}

/** Bande du bas à gauche de la carte (« UNL • 121/219 »), agrandie et contrastée */
function codeStrip(src: Src, sx: number, sy: number, sw: number, sh: number) {
  const c = canvas()
  const x = sx, y = sy + sh * 0.93, w = sw * 0.55, h = sh * 0.07
  c.width = 1000; c.height = Math.round((h / w) * 1000)
  const ctx = c.getContext('2d')!
  ctx.filter = 'grayscale(1) contrast(1.8)'
  ctx.drawImage(src, x, y, w, h, 0, 0, c.width, c.height)
  return c
}

export default function Scan() {
  const { cards, prices, byId } = useData()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [camOn, setCamOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState('')
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [foil, setFoil] = useState(false)
  const [added, setAdded] = useState<Added[]>([])
  const [preview, setPreview] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [toast, setToast] = useState<{ text: string; card?: Card } | null>(null)
  const matchesRef = useRef<HTMLDivElement>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  function showToast(text: string, card?: Card) {
    setToast({ text, card })
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => { setToast(null); setFeedback((f) => (f === 'added' ? null : f)) }, 2600)
  }
  const scanId = useRef(0)

  useEffect(() => {
    getIndex().then(() => setReady(true)).catch(() => setStatus('Impossible de charger les empreintes des cartes. Vérifie ta connexion.'))
    return () => streamRef.current?.getTracks().forEach((t) => t.stop())
  }, [])

  /** Recherche manuelle : nom (même partiel) et/ou code set + numéro, ex. « ogn 42 » ou « jinx » */
  function searchManual(q: string) {
    setManual(q)
    const tokens = normalize(q).split(' ').filter(Boolean)
    if (!tokens.length || q.trim().length < 2) { setMatches(null); setStatus(''); return }
    const res = cards.filter((c) => {
      if (c.super === 'Token') return false
      const hay = normalize(`${c.name} ${c.set}`)
      return tokens.every((t) => (/^\d+$/.test(t) ? c.num === Number(t) : hay.includes(t)))
    }).slice(0, 24)
    setPreview(null)
    setMatches(res.map((card) => ({ card, score: 1 })))
    setStatus(res.length ? 'Touche la bonne carte pour l’ajouter à ta collection :' : 'Aucune carte trouvée.')
  }

  async function startCam() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false })
      streamRef.current = s
      setCamOn(true)
      requestAnimationFrame(() => { if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play() } })
      getWorker().catch(() => {}) // préchargement de la lecture du numéro
    } catch (e) {
      setStatus('Caméra indisponible : ' + (e as Error).message + '. Utilise « Importer une photo ».')
    }
  }
  function stopCam() {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setCamOn(false)
  }

  async function recognize(src: Src, srcW: number, srcH: number, sx: number, sy: number, sw: number, sh: number) {
    const id = ++scanId.current
    setBusy(true); setMatches(null); setManual(''); setFeedback(null); setStatus('Analyse de la carte…')
    try {
      const pv = canvas(); pv.width = 240; pv.height = 335
      pv.getContext('2d')!.drawImage(src, sx, sy, sw, sh, 0, 0, 240, 335)
      setPreview(pv.toDataURL('image/jpeg', 0.7))

      // 1) Reconnaissance par l'image (rapide, fonctionne même si le texte est illisible)
      const index = await getIndex()
      const ranked = rank(index, queriesFor(src, srcW, srcH, sx, sy, sw, sh), 10)
      let list: Match[] = ranked.map((r) => ({ card: byId.get(r.id)!, score: r.score })).filter((m) => m.card)
      const [a, b] = list
      const sure = a && a.score > 0.55 && (!b || a.score - b.score > 0.04 || normalize(a.card.name) === normalize(b.card.name))
      setMatches(list)
      setStatus(sure ? 'Carte reconnue ! Touche-la pour l’ajouter (ou choisis la bonne variante) :' : 'Choisis la bonne carte parmi les propositions :')
      setBusy(false)
      if (list.length) {
        setFeedback(sure ? 'ok' : 'maybe')
        signal(sure ? 'ok' : 'maybe')
        // Sans caméra (photo importée), on fait défiler jusqu'aux propositions
        if (!streamRef.current) setTimeout(() => matchesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
      }

      // 2) Bonus : lecture du numéro de collection pour départager les variantes.
      // En cas d'échec (hors ligne, photo floue…), on garde simplement le résultat par l'image.
      let text = ''
      try {
        const w = await getWorker()
        text = (await w.recognize(codeStrip(src, sx, sy, sw, sh))).data.text
      } catch { return }
      if (id !== scanId.current) return
      const m = text.toUpperCase().match(/(?:([A-Z]{2,4})\W{0,3})?(\d{1,3})\s*[*A-Z]?\s*\/\s*\d{2,3}/)
      if (!m) return
      const num = Number(m[2]), set = m[1]
      let hit = list.find((x) => x.card.num === num && (!set || x.card.set === set))
      if (!hit && set) {
        const c = cards.find((x) => x.set === set && x.num === num && !x.alt && !x.sig)
        if (c) hit = { card: c, score: 0 }
      }
      if (hit) {
        list = [{ ...hit, byCode: true }, ...list.filter((x) => x.card.id !== hit!.card.id)]
        setMatches(list)
        setFeedback('ok')
        setStatus(`Carte confirmée par son numéro (${set ?? hit.card.set} ${num}) ! Touche-la pour l’ajouter :`)
      }
    } catch (e) {
      if (id === scanId.current) setStatus('Erreur : ' + ((e as Error)?.message ?? String(e)))
    } finally {
      if (id === scanId.current) setBusy(false)
    }
  }

  function captureFrame() {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    // Zone du cadre de visée, convertie en pixels vidéo (object-fit: cover)
    const el = v.getBoundingClientRect()
    const scale = Math.max(el.width / v.videoWidth, el.height / v.videoHeight)
    const offX = (v.videoWidth * scale - el.width) / 2, offY = (v.videoHeight * scale - el.height) / 2
    const gw = Math.min(el.height * 0.86 * RATIO, el.width * 0.9), gh = gw / RATIO
    const gx = (el.width - gw) / 2, gy = (el.height - gh) / 2
    recognize(v, v.videoWidth, v.videoHeight, (gx + offX) / scale, (gy + offY) / scale, gw / scale, gh / scale)
  }

  function fromFile(file: File) {
    const img = new Image()
    img.onload = () => {
      // Photo supposée centrée sur la carte : plus grande zone au format carte
      let sw = img.width * 0.92, sh = sw / RATIO
      if (sh > img.height * 0.92) { sh = img.height * 0.92; sw = sh * RATIO }
      recognize(img, img.width, img.height, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh)
      URL.revokeObjectURL(img.src)
    }
    img.src = URL.createObjectURL(file)
  }

  async function confirm(card: Card) {
    scanId.current++
    await addOwned(card.id, 1, foil)
    setAdded((a) => [{ card, foil, at: Date.now() }, ...a])
    setMatches(null); setPreview(null); setManual('')
    setStatus(`✓ ${card.name} ajoutée${foil ? ' (foil)' : ''}. Carte suivante !`)
    setFeedback('added')
    signal('added')
    showToast(`Ajoutée à ta collection${foil ? ' (foil)' : ''}`, card)
  }
  async function undo(i: number) {
    const it = added[i]
    await addOwned(it.card.id, -1, it.foil)
    setAdded((a) => a.filter((_, j) => j !== i))
  }

  const sessionValue = added.reduce((s, a) => s + (unitPrice(prices[a.card.id], a.foil) ?? 0), 0)

  return (
    <div className="page">
      <header className="page-head"><h1>Scanner</h1><span className="muted">{added.length} ajoutée(s) · {eur(sessionValue)}</span></header>

      {camOn ? (
        <div className="scanner">
          <video ref={videoRef} playsInline muted />
          <div className={'guide' + (feedback ? ' fb-' + feedback : '')} />
          {matches && matches.length > 0 && (
            <div className={'scan-result ' + (feedback === 'maybe' ? 'maybe' : 'ok')}>
              <CardImg card={matches[0].card} w={200} />
              <div className="scan-result-info">
                <span className="small">{feedback === 'maybe' ? 'Est-ce cette carte ?' : 'Carte reconnue'}{matches[0].byCode && ' · n° ✓'}</span>
                <b>{matches[0].card.name.replace(/\s*\([^)]*\)$/, '')}</b>
                <span className="small">{variantLabel(matches[0].card)} · {matches[0].card.set} {matches[0].card.num} · {eur(unitPrice(prices[matches[0].card.id], foil))}</span>
                <div className="row">
                  <button className="btn small" onClick={() => confirm(matches[0].card)}>✓ Ajouter</button>
                  {matches.length > 1 && <button className="btn ghost small" onClick={() => matchesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Autres choix ({matches.length - 1})</button>}
                </div>
              </div>
            </div>
          )}
          <div className="scan-controls">
            <button className="btn ghost" onClick={stopCam}>Arrêter</button>
            <button className="shutter" disabled={busy || !ready} onClick={captureFrame} aria-label="Scanner">{busy || !ready ? '…' : ''}</button>
            <label className="check foil-toggle"><input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> Foil</label>
          </div>
        </div>
      ) : (
        <div className="scan-start">
          <p>Pose la carte à plat et <b>remplis bien le cadre</b> avec la carte (bords de la carte sur les bords du cadre). Évite les reflets, puis appuie sur le bouton. L'app reconnaît la carte grâce à son <b>illustration</b>, puis confirme avec le numéro quand il est lisible.</p>
          <div className="actions">
            <button className="btn" onClick={startCam}>📷 Ouvrir la caméra</button>
            <button className="btn ghost" onClick={() => fileRef.current?.click()}>Importer une photo</button>
            <label className="check"><input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> Foil</label>
          </div>
          {!ready && <p className="muted small">Préparation du scanner…</p>}
        </div>
      )}
      <div className="row manual">
        <input className="search" type="search" value={manual} onChange={(e) => searchManual(e.target.value)} placeholder="Ou tape le nom / le code (ex. jinx, OGN 42)" aria-label="Recherche manuelle" />
      </div>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) fromFile(f); e.target.value = '' }} />

      {(status || preview) && (
        <div className="status-row">
          {preview && <img className="scan-preview" src={preview} alt="Ta photo" />}
          {status && <p className="status">{status}</p>}
        </div>
      )}

      {matches && matches.length > 0 && (
        <div className="matches" ref={matchesRef}>
          {matches.map((m, i) => (
            <button key={m.card.id} className={'match' + (i === 0 ? ' best' : '')} onClick={() => confirm(m.card)}>
              <CardImg card={m.card} w={200} />
              <span className="small">
                <b>{m.card.name.replace(/\s*\([^)]*\)$/, '')}</b><br />
                {variantLabel(m.card)} · {m.card.set} {m.card.num}<br />
                {eur(unitPrice(prices[m.card.id], foil))}{m.byCode && ' · n° ✓'}
              </span>
            </button>
          ))}
        </div>
      )}

      {toast && (
        <div className="scan-toast" role="status">
          {toast.card && <CardImg card={toast.card} w={200} />}
          <div><b>✓ {toast.text}</b>{toast.card && <span className="small">{toast.card.name}</span>}</div>
        </div>
      )}

      {added.length > 0 && (
        <section className="box">
          <h3>Ajoutées pendant cette session</h3>
          {added.map((a, i) => (
            <div key={a.at} className="list-row slim">
              <span>{a.card.name} <span className="muted small">{a.card.set} {a.card.num}{a.foil ? ' · foil' : ''}</span></span>
              <button className="btn ghost small" onClick={() => undo(i)}>Annuler</button>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
