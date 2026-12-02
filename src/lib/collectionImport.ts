import { baseName, normalize } from './data'
import type { Card } from './types'

export interface ImportLine { line: string; card: Card; qty: number; foil: boolean }

/**
 * Lit une liste de cartes, une par ligne. Formats acceptés :
 *   3 Jinx - Loose Cannon
 *   2x Bewitching Spirit foil
 *   OGN 42            (code du set + numéro)
 *   1 UNL-121/219
 *   Vi - Piltover Enforcer (Signature)
 */
export function parseCollectionText(text: string, cards: Card[]) {
  const setIds = new Set(cards.map((c) => c.set))
  const found: ImportLine[] = []
  const unknown: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    let l = raw.trim()
    if (!l || l.startsWith('#')) continue
    let qty = 1
    let foil = false
    const q = l.match(/^(\d+)\s*x?\s+/i)
    if (q) { qty = Number(q[1]); l = l.slice(q[0].length) }
    if (/\bfoil\b/i.test(l)) { foil = true; l = l.replace(/\s*\bfoil\b\s*/i, ' ').trim() }

    let card: Card | undefined
    const code = l.match(/^([A-Za-z]{2,4})\s*[-\s#]?\s*0*(\d{1,3})(?:\s*\/\s*\d+)?$/)
    if (code && setIds.has(code[1].toUpperCase())) {
      const set = code[1].toUpperCase(), num = Number(code[2])
      const same = cards.filter((c) => c.set === set && c.num === num)
      card = same.find((c) => !c.alt && !c.sig && !c.over) ?? same[0]
    }
    if (!card) {
      const exact = cards.find((c) => c.name.toLowerCase() === l.toLowerCase())
      const bn = baseName(l)
      const byBase = cards.filter((c) => baseName(c.name) === bn)
      card = exact ?? byBase.find((c) => !c.alt && !c.sig && !c.over) ?? byBase[0]
      if (!card && bn.length >= 3) {
        // nom partiel : "Vi Piltover", "piltover enforcer"…
        const part = cards.filter((c) => c.super !== 'Token' && normalize(c.name).includes(bn))
        const names = new Set(part.map((c) => baseName(c.name)))
        if (names.size === 1) card = part.find((c) => !c.alt && !c.sig && !c.over) ?? part[0]
        else if (names.size > 1) { unknown.push(`${raw.trim()} (ambigu : ${[...names].slice(0, 3).join(', ')}…)`); continue }
      }
    }
    if (card) found.push({ line: raw.trim(), card, qty, foil })
    else unknown.push(raw.trim())
  }
  return { found, unknown }
}
