// Empreinte visuelle d'une carte : petite grille de l'illustration (niveaux de gris
// normalisés + chrominance). Même code pour le script de données (Node) et l'app.
// Testé sur photos simulées (flou, reflet, perspective, mauvais cadrage) :
// ~96 % de bonne carte en 1re position, ~99 % dans les 5 premières.

export const FP_W = 160 // carte normalisée en portrait
export const FP_H = 223
export const FP_G = 16 // grille G x G
export const FP_DIM = FP_G * FP_G * 3
const ART = [0.07, 0.05, 0.93, 0.52] // x0, y0, x1, y1 de l'illustration

/** Décalages/échelles testés sur la photo pour compenser un cadrage imparfait */
export const FP_OFFSETS: [number, number, number][] = []
for (const dx of [-0.04, 0, 0.04]) for (const dy of [-0.04, 0, 0.04]) for (const s of [0.94, 1, 1.06]) FP_OFFSETS.push([dx, dy, s])

/**
 * px : pixels RGBA (ou RGB si channels = 3) d'une image FP_W x FP_H de la carte, en portrait.
 * Renvoie un vecteur unitaire de dimension FP_DIM.
 */
export function descriptor(px: ArrayLike<number>, channels = 4): Float32Array {
  const G = FP_G
  const x0 = Math.round(ART[0] * FP_W), y0 = Math.round(ART[1] * FP_H)
  const x1 = Math.round(ART[2] * FP_W), y1 = Math.round(ART[3] * FP_H)
  const r = new Float32Array(G * G), g = new Float32Array(G * G), b = new Float32Array(G * G)
  for (let cy = 0; cy < G; cy++) {
    const ya = y0 + Math.floor(((y1 - y0) * cy) / G), yb = y0 + Math.floor(((y1 - y0) * (cy + 1)) / G)
    for (let cx = 0; cx < G; cx++) {
      const xa = x0 + Math.floor(((x1 - x0) * cx) / G), xb = x0 + Math.floor(((x1 - x0) * (cx + 1)) / G)
      let sr = 0, sg = 0, sb = 0, n = 0
      for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
        const i = (y * FP_W + x) * channels
        sr += px[i]; sg += px[i + 1]; sb += px[i + 2]; n++
      }
      const k = cy * G + cx
      r[k] = sr / n; g[k] = sg / n; b[k] = sb / n
    }
  }
  const N = G * G
  const gray = new Float32Array(N), rc = new Float32Array(N), gc = new Float32Array(N)
  let gm = 0, rm = 0, gcm = 0
  for (let k = 0; k < N; k++) {
    gray[k] = (r[k] + g[k] + b[k]) / 3
    const s = r[k] + g[k] + b[k] + 1e-3
    rc[k] = r[k] / s; gc[k] = g[k] / s
    gm += gray[k]; rm += rc[k]; gcm += gc[k]
  }
  gm /= N; rm /= N; gcm /= N
  let gv = 0, cn = 0
  for (let k = 0; k < N; k++) {
    gray[k] -= gm; rc[k] -= rm; gc[k] -= gcm
    gv += gray[k] * gray[k]; cn += rc[k] * rc[k] + gc[k] * gc[k]
  }
  const gs = Math.sqrt(gv / N) + 1e-6, cs = Math.sqrt(cn) + 1e-6, sq = Math.sqrt(N)
  const out = new Float32Array(FP_DIM)
  let norm = 0
  for (let k = 0; k < N; k++) {
    out[k] = gray[k] / gs / sq
    out[N + k] = (rc[k] / cs) * 0.6
    out[2 * N + k] = (gc[k] / cs) * 0.6
  }
  for (let k = 0; k < FP_DIM; k++) norm += out[k] * out[k]
  norm = Math.sqrt(norm) + 1e-9
  for (let k = 0; k < FP_DIM; k++) out[k] /= norm
  return out
}

export function quantize(v: Float32Array): Int8Array {
  let m = 1e-9
  for (const x of v) m = Math.max(m, Math.abs(x))
  return Int8Array.from(v, (x) => Math.round((x / m) * 127))
}

export interface FingerprintIndex { ids: string[]; matrix: Float32Array }

/** bin : Int8 [n x FP_DIM] ; ids : id de carte pour chaque ligne (une carte paysage a 2 lignes) */
export function loadIndex(bin: ArrayBuffer, ids: string[]): FingerprintIndex {
  const q = new Int8Array(bin)
  const matrix = new Float32Array(q.length)
  for (let r = 0; r < ids.length; r++) {
    let n = 0
    for (let k = 0; k < FP_DIM; k++) n += q[r * FP_DIM + k] ** 2
    n = Math.sqrt(n) || 1
    for (let k = 0; k < FP_DIM; k++) matrix[r * FP_DIM + k] = q[r * FP_DIM + k] / n
  }
  return { ids, matrix }
}

/** Classe les cartes : pour chacune, meilleure similarité sur tous les recadrages de la requête */
export function rank(index: FingerprintIndex, queries: Float32Array[], top = 12) {
  const best = new Map<string, number>()
  const { ids, matrix } = index
  for (let r = 0; r < ids.length; r++) {
    let m = -1
    for (const q of queries) {
      let s = 0
      const off = r * FP_DIM
      for (let k = 0; k < FP_DIM; k++) s += matrix[off + k] * q[k]
      if (s > m) m = s
    }
    if (m > (best.get(ids[r]) ?? -2)) best.set(ids[r], m)
  }
  return [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([id, score]) => ({ id, score }))
}
