import { useEffect, useRef, useState } from 'react'
import type { Worker } from 'tesseract.js'
import { CardImg, variantLabel } from '../components/common'
import { eur, normalize, unitPrice, useData } from '../lib/data'
import { addOwned } from '../lib/db'
import { matchOcr, type ScanMatch } from '../lib/scan'
import type { Card } from '../lib/types'

const RATIO = 744 / 1039 // largeur / hauteur d'une carte

let workerPromise: Promise<Worker> | null = null
function getWorker() {
  workerPromise ??= import('tesseract.js').then(({ createWorker }) => createWorker('eng'))
  return workerPromise
}

/** Niveaux de gris + contraste, mis à l'échelle */
function prepare(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, targetW: number) {
  const c = document.createElement('canvas')
  c.width = targetW
  c.height = Math.round((sh / sw) * targetW)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.filter = 'grayscale(1) contrast(1.6)'
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height)
  return c
}

interface Added { card: Card; foil: boolean; at: number }

export default function Scan() {
  const { cards, sets, prices } = useData()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [camOn, setCamOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [matches, setMatches] = useState<ScanMatch[] | null>(null)
  const [ocrText, setOcrText] = useState('')
  const [foil, setFoil] = useState(false)
  const [added, setAdded] = useState<Added[]>([])
  const [preview, setPreview] = useState<string | null>(null)
  const [manual, setManual] = useState('')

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
    setMatches(res.map((card) => ({ card, score: 1, reason: 'Recherche' })))
    setStatus(res.length ? 'Touche la bonne carte pour l\u2019ajouter à ta collection :' : 'Aucune carte trouvée.')
  }

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), [])

  async function startCam() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      streamRef.current = s
      setCamOn(true)
      requestAnimationFrame(() => { if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play() } })
      getWorker() // préchargement de l'OCR
    } catch (e) {
      setStatus('Caméra indisponible : ' + (e as Error).message + '. Utilise « Importer une photo ».')
    }
  }
  function stopCam() {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setCamOn(false)
  }

  async function recognize(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number) {
    setBusy(true); setMatches(null); setStatus('Lecture de la carte…')
    try {
      const full = prepare(src, sx, sy, sw, sh, 1000)
      setPreview(full.toDataURL('image/jpeg', 0.6))
      const bottom = prepare(src, sx, sy + sh * 0.86, sw, sh * 0.14, 1400) // code set + numéro
      const w = await getWorker()
      const [a, b] = await Promise.all([w.recognize(full), w.recognize(bottom)])
      const text = a.data.text + '\n' + b.data.text
      setOcrText(text)
      const m = matchOcr(text, cards, sets.map((s) => s.id))
      setMatches(m)
      setStatus(m.length ? (m[0].reason.startsWith('Code') ? 'Carte identifiée par son numéro.' : 'Choisis la bonne carte :') : 'Aucune carte reconnue. Rapproche-toi, évite les reflets, ou cherche à la main.')
    } catch (e) {
      setStatus('Erreur OCR : ' + (e as Error).message)
    } finally { setBusy(false) }
  }

  function captureFrame() {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    // Zone du cadre de visée, convertie en pixels vidéo (object-fit: cover)
    const el = v.getBoundingClientRect()
    const scale = Math.max(el.width / v.videoWidth, el.height / v.videoHeight)
    const dispW = v.videoWidth * scale, dispH = v.videoHeight * scale
    const offX = (dispW - el.width) / 2, offY = (dispH - el.height) / 2
    const gh = el.height * 0.86, gw = Math.min(gh * RATIO, el.width * 0.9)
    const gx = (el.width - gw) / 2, gy = (el.height - gw / RATIO) / 2
    recognize(v, (gx + offX) / scale, (gy + offY) / scale, gw / scale, gw / RATIO / scale)
  }

  function fromFile(file: File) {
    const img = new Image()
    img.onload = () => {
      // On suppose la carte cadrée sur la photo : on garde la plus grande zone au bon ratio
      let sw = img.width, sh = img.width / RATIO
      if (sh > img.height) { sh = img.height; sw = sh * RATIO }
      recognize(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh)
      URL.revokeObjectURL(img.src)
    }
    img.src = URL.createObjectURL(file)
  }

  async function confirm(card: Card) {
    await addOwned(card.id, 1, foil)
    setAdded((a) => [{ card, foil, at: Date.now() }, ...a])
    setMatches(null); setPreview(null); setManual('')
    setStatus(`✓ ${card.name} ajoutée${foil ? ' (foil)' : ''}. Carte suivante !`)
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
          <div className="guide" />
          <div className="scan-controls">
            <button className="btn ghost" onClick={stopCam}>Arrêter</button>
            <button className="shutter" disabled={busy} onClick={captureFrame} aria-label="Scanner">{busy ? '…' : ''}</button>
            <label className="check foil-toggle"><input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> Foil</label>
          </div>
        </div>
      ) : (
        <div className="scan-start">
          <p>Place la carte bien à plat dans le cadre, avec une bonne lumière et sans reflet, puis appuie sur le bouton. L'app lit le <b>nom</b> et le <b>numéro de collection</b> (ex. OGN 042/298) pour identifier la carte.</p>
          <div className="actions">
            <button className="btn" onClick={startCam}>📷 Ouvrir la caméra</button>
            <button className="btn ghost" onClick={() => fileRef.current?.click()}>Importer une photo</button>
            <label className="check"><input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> Foil</label>
          </div>
        </div>
      )}
      <div className="row manual">
        <input className="search" type="search" value={manual} onChange={(e) => searchManual(e.target.value)} placeholder="Ou tape le nom / le code (ex. jinx, OGN 42)" aria-label="Recherche manuelle" />
      </div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) fromFile(f); e.target.value = '' }} />

      {status && <p className="status">{status}</p>}

      {matches && matches.length > 0 && (
        <div className="matches">
          {preview && <img className="scan-preview" src={preview} alt="Capture" />}
          {matches.map((m) => (
            <button key={m.card.id} className="match" onClick={() => confirm(m.card)}>
              <CardImg card={m.card} w={200} />
              <span className="small"><b>{m.card.name.replace(/\s*\([^)]*\)$/, '')}</b><br />{variantLabel(m.card)} · {m.card.set} {m.card.num}<br />{eur(unitPrice(prices[m.card.id], foil))}</span>
            </button>
          ))}
        </div>
      )}
      {ocrText && <details className="muted small"><summary>Texte lu (debug)</summary><pre>{ocrText}</pre></details>}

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
