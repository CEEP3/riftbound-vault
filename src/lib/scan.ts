import { baseName, normalize } from './data'
import type { Card } from './types'

export interface ScanMatch { card: Card; score: number; reason: string }

function trigrams(s: string) {
  const t = new Set<string>()
  const p = `  ${s} `
  for (let i = 0; i < p.length - 2; i++) t.add(p.slice(i, i + 3))
  return t
}

/**
 * Trouve les cartes correspondant au texte lu par l'OCR.
 * 1) code de collection ("OGN 042/298") → correspondance exacte
 * 2) sinon similarité du nom (trigrammes) sur chaque ligne du texte
 */
export function matchOcr(text: string, cards: Card[], setIds: string[]): ScanMatch[] {
  const results = new Map<string, ScanMatch>()
  const push = (card: Card, score: number, reason: string) => {
    const cur = results.get(card.id)
    if (!cur || cur.score < score) results.set(card.id, { card, score, reason })
  }

  const upper = text.toUpperCase().replace(/[•·]/g, ' ')
  const codeRe = new RegExp(`\\b(${setIds.join('|')})\\s*[-.:]?\\s*([0-9OIl]{1,3})[*a-z]?\\s*/\\s*([0-9OIl]{2,3})`, 'gi')
  for (const m of upper.matchAll(codeRe)) {
    const num = Number(m[2].replace(/O/g, '0').replace(/[Il]/g, '1'))
    for (const c of cards) if (c.set === m[1].toUpperCase() && c.num === num) push(c, 2, `Code ${m[1]} ${num}`)
  }

  // Lignes de texte candidates (le nom est souvent sur une seule ligne)
  const lines = text.split(/\n+/).map(normalize).filter((l) => l.length >= 3)
  const whole = normalize(text)
  if (lines.length) {
    const names = new Map<string, Card[]>()
    for (const c of cards) {
      if (c.super === 'Token') continue
      const k = baseName(c.name)
      if (!names.has(k)) names.set(k, [])
      names.get(k)!.push(c)
    }
    const lineTri = lines.map(trigrams)
    for (const [name, group] of names) {
      // Le nom complet "vi piltover enforcer" et le titre seul "piltover enforcer"
      const parts = [name, ...(group[0].name.includes(' - ') ? [baseName(group[0].name.split(' - ')[1])] : [])]
      let best = 0
      for (const part of parts) {
        if (part.length < 4) continue
        if (whole.includes(part)) best = Math.max(best, 1)
        const nt = trigrams(part)
        for (const lt of lineTri) {
          let inter = 0
          for (const g of nt) if (lt.has(g)) inter++
          best = Math.max(best, inter / nt.size * (part === name ? 1 : 0.9))
        }
      }
      if (best >= 0.45) for (const c of group) push(c, best, 'Nom')
    }
  }
  return [...results.values()].sort((a, b) => b.score - a.score || Number(a.card.alt) - Number(b.card.alt)).slice(0, 12)
}
