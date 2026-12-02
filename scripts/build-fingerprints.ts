// Calcule l'empreinte visuelle de chaque carte (pour le scanner).
// Incrémental : ne télécharge que les cartes nouvelles ou dont l'image a changé.
// Usage : npm run fingerprints   (lancé après update-data)
import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { FP_DIM, FP_H, FP_W, descriptor, quantize } from '../src/lib/fingerprint.ts'

const DATA = new URL('../public/data/', import.meta.url)
type C = { id: string; img: string; orientation: string; super: string | null }
const cards: C[] = JSON.parse(await readFile(new URL('cards.json', DATA), 'utf8'))

// Empreintes existantes, réutilisées si l'image n'a pas changé
const old = new Map<string, { img: string; rows: Int8Array[] }>()
try {
  const meta = JSON.parse(await readFile(new URL('fingerprints.json', DATA), 'utf8'))
  const bin = new Int8Array((await readFile(new URL('fingerprints.bin', DATA))).buffer.slice(0))
  if (meta.dim === FP_DIM) meta.ids.forEach((id: string, r: number) => {
    const e = old.get(id) ?? { img: meta.imgs[id], rows: [] }
    e.rows.push(bin.slice(r * FP_DIM, (r + 1) * FP_DIM))
    old.set(id, e)
  })
} catch { /* première exécution */ }

async function fetchImg(url: string) {
  const u = `${url}${url.includes('?') ? '&' : '?'}w=320&fm=webp&q=85`
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(u)
      if (!r.ok) throw new Error(`${r.status} ${u}`)
      return Buffer.from(await r.arrayBuffer())
    } catch (e) {
      if (i >= 4) throw e
      await new Promise((res) => setTimeout(res, 1000 * 2 ** i))
    }
  }
}

async function rowsFor(c: C): Promise<Int8Array[]> {
  const buf = await fetchImg(c.img)
  const meta = await sharp(buf).metadata()
  const landscape = (meta.width ?? 0) > (meta.height ?? 0)
  // Une carte paysage (champ de bataille) peut être photographiée tournée d'un côté ou de l'autre
  const angles = landscape ? [90, 270] : [0]
  const out: Int8Array[] = []
  for (const a of angles) {
    const { data } = await sharp(buf).rotate(a).resize(FP_W, FP_H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    out.push(quantize(descriptor(data, 3)))
  }
  return out
}

const targets = cards.filter((c) => c.super !== 'Token')
const result = new Map<string, Int8Array[]>()
const todo = targets.filter((c) => { const o = old.get(c.id); if (o && o.img === c.img) { result.set(c.id, o.rows); return false } return true })
console.log(`${targets.length - todo.length} empreintes réutilisées, ${todo.length} à calculer`)
let done = 0, failed = 0
const queue = [...todo]
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    try { result.set(c.id, await rowsFor(c)) } catch (e) { failed++; console.warn('Échec', c.id, (e as Error).message) }
    if (++done % 200 === 0) console.log(`  ${done}/${todo.length}`)
  }
}))

const ids: string[] = []
const imgs: Record<string, string> = {}
const rows: Int8Array[] = []
for (const c of targets) {
  const r = result.get(c.id)
  if (!r) continue
  imgs[c.id] = c.img
  for (const row of r) { ids.push(c.id); rows.push(row) }
}
const bin = new Int8Array(rows.length * FP_DIM)
rows.forEach((r, i) => bin.set(r, i * FP_DIM))
await writeFile(new URL('fingerprints.bin', DATA), bin)
await writeFile(new URL('fingerprints.json', DATA), JSON.stringify({ dim: FP_DIM, ids, imgs }))
console.log(`${rows.length} empreintes écrites (${(bin.length / 1024).toFixed(0)} Ko), ${failed} échec(s)`)
