/**
 * Which item of the household a shortened receipt name stands for. The household's own names are
 * the dictionary: a receipt word fits an item's word if it can be a shortening of it and is not
 * more likely short for something else. Pure, and careful: a wrong match is worse than none.
 */
import { tidyName } from './names.js'
import {
  BRANDS, BY_THE_PIECE, DESCRIBES, DESCRIBES_ONLY, EASILY_TAKEN, KNOWN, SAME, SIZE, SIZE_WORDS, STORE_BRANDS, WHOLE_WORDS,
} from './receiptWords.js'

/** Upper case, without punctuation, product numbers or spare spaces: how a receipt line is remembered. */
export function cleanReceiptText(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase()
    .replace(/[^A-Z0-9%]+/g, ' ')
    .split(' ')
    .filter((word) => word && !/^\d{5,}[A-Z]{0,2}$/.test(word))
    .join(' ')
}

// ---- Words ----

function singular(word: string): string {
  if (word.length < 4 || /(?:ss|us|is)$/.test(word)) return word
  if (/(?:cook|brown|smooth|vegg|gumm)ies$/.test(word)) return word.slice(0, -1)
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (/(?:oes|ches|shes|xes)$/.test(word)) return word.slice(0, -2)
  return word.endsWith('s') ? word.slice(0, -1) : word
}

const WORDS = new Set([...WHOLE_WORDS, ...DESCRIBES].map(singular).filter((word) => word.length > 1))
/** The words by their first letter, which a shortening keeps. */
const BY_LETTER = new Map<string, string[]>()
for (const word of WORDS) BY_LETTER.set(word[0]!, [...(BY_LETTER.get(word[0]!) ?? []), word])

/** Whether these are the words at a place in a line. */
const at = (words: string[], place: number, part: string[]) => part.every((word, i) => words[place + i] === word)

/** For each word, whether it is part of a store's or maker's name. */
function brandWords(words: string[]): boolean[] {
  const branded = words.map(() => false)
  for (let place = 0; place < words.length; place++) {
    for (const brand of BRANDS) if (at(words, place, brand)) branded.fill(true, place, place + brand.length)
  }
  return branded
}
const ONE_WORD_BRANDS = new Set(BRANDS.filter((brand) => brand.length === 1 && brand[0]!.length > 3).map(([word]) => word!))

/** Signs the camera takes for one another. */
const LOOK_ALIKES: [string, string][] = [
  ['0', 'o'], ['1', 'i'], ['1', 'l'], ['i', 'l'], ['5', 's'], ['8', 'b'], ['6', 'g'], ['2', 'z'],
  ['rn', 'm'], ['n', 'm'], ['vv', 'w'], ['cl', 'd'],
]

/** The word with one sign, or pair of signs, read for its look-alike. */
function misreadings(word: string): string[] {
  const all: string[] = []
  for (const [x, y] of LOOK_ALIKES) {
    for (const [from, to] of [[x, y], [y, x]] as const) {
      for (let place = word.indexOf(from); place >= 0; place = word.indexOf(from, place + 1)) {
        all.push(word.slice(0, place) + to + word.slice(place + from.length))
      }
    }
  }
  return all
}

/**
 * One letter wrong, missing or added. Shorter words are too often other words (perch and peach,
 * wafer and water), so for them only a look-alike counts.
 */
function oneOff(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false
  if (a.length < 7 || b.length < 7) return misreadings(a).includes(b)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [skipA, skipB] = a.length === b.length ? [1, 1] : a.length > b.length ? [1, 0] : [0, 1]
  return a.slice(i + skipA) === b.slice(i + skipB)
}

// ---- Shortenings ----

/** How sure a word is: 1 is the word itself, `KNOWN_FIT` a listed short form, less one worked out. */
const KNOWN_FIT = 0.95
/** Enough to go by without the help of another word. */
const FIRM = 0.7
/** Meanings closer than this are as likely as one another. */
const CLOSE = 0.06

const squeeze = (word: string) => word.replace(/ck/g, 'k').replace(/(.)\1/g, '$1')
const consonants = (word: string) => word[0]! + word.slice(1).replace(/[aeiouy]/g, '')

/** How well `short` can be a word left with mostly its consonants. */
function thinned(short: string, full: string): number {
  let place = 0
  for (const letter of short) {
    place = full.indexOf(letter, place) + 1
    if (place === 0) return 0
  }
  const [has, all] = [consonants(short), consonants(full)]
  if (has.length === all.length) return has.length < 2 ? 0 : short.length > 2 ? 0.85 : 0.62
  if (has.length === all.length - 1 && has.length > 2) return 0.72
  // Cut off after its vowels went, or two letters more gone out of a long word.
  if (has.length > 2 && all.startsWith(has)) return 0.72
  return has.length === all.length - 2 && has.length > 3 ? 0.64 : 0
}

/** How well `short` can be a shortening of `full`: a cut-off start, or mostly its consonants. 0: not at all. */
function shortening(short: string, full: string): number {
  if (short.length < 2 || short.length >= full.length || short[0] !== full[0]) return 0
  const cutOff = short.length > 2 && full.startsWith(short) ? 0.76 + 0.1 * short.length / full.length : 0
  // Of doubled letters, one is often left: "chkn", "brccli".
  const single = squeeze(full)
  return Math.max(cutOff, thinned(short, full), single === full ? 0 : thinned(squeeze(short), single))
}

/** The same, for a word that may be a plural: "BNS" has both consonants of "bun", and its "s". */
const shorteningOf = (word: string, full: string) =>
  Math.max(shortening(word, full), shortening(singular(word), full), word.endsWith('s') ? shortening(word, `${full}s`) : 0)

interface Word {
  /** In the singular. */
  text: string
  /** Part of a store's or maker's name. */
  brand: boolean
  /** What it can stand for, and how likely. Empty for a word that is not known. */
  means: Map<string, number>
  /** Worked out from a sign that may have been misread. */
  guessed: boolean
}

const kept = new Map<string, Pick<Word, 'means' | 'guessed'>>()

/** Every meaning of a word by itself. */
function meaningsOf(raw: string): Pick<Word, 'means' | 'guessed'> {
  const before = kept.get(raw)
  if (before) return before
  const text = singular(raw)
  const means = new Map<string, number>()
  let guessed = false
  const workOut = (word: string, most: number) => {
    for (const full of BY_LETTER.get(word[0]!) ?? []) {
      const fit = Math.min(most, shorteningOf(word, full))
      if (fit > (means.get(full) ?? 0)) means.set(full, fit)
    }
  }
  if (WORDS.has(text)) means.set(text, 1)
  else if (/^[a-z]+$/.test(raw)) {
    const known = KNOWN.get(raw) ?? KNOWN.get(text)
    for (const full of known ?? []) means.set(full, KNOWN_FIT)
    workOut(raw, known ? 0.8 : 1)
    if (means.size === 0 && raw.length > 3) {
      for (const word of misreadings(text)) {
        if (WORDS.has(word)) means.set(word, 0.9)
        else {
          for (const full of KNOWN.get(word) ?? []) means.set(full, 0.8)
          workOut(word, 0.75)
        }
      }
      guessed = means.size > 0
    }
  }
  const made = { means, guessed }
  // Receipts and lists are short, but the page may stay open for weeks.
  if (kept.size > 5000) kept.clear()
  kept.set(raw, made)
  return made
}

/** How surely a piece of a run-together word is something. */
function pieceFit(piece: string): number {
  if (SIZE.test(piece)) return 1
  if (piece.length < 3) return 0
  if (WORDS.has(singular(piece))) return 1
  if (KNOWN.has(piece)) return 0.9
  if (piece.length < 4) return 0
  return 0.8 * Math.max(0, ...[...meaningsOf(piece).means.values()].filter((fit) => fit >= 0.76))
}

/** "CKNTHIG" is "ckn" and "thig", with nothing left over; a brand can only come first. */
function runTogether(raw: string): string[] {
  if (raw.length < 6 || meaningsOf(raw).means.size > 0 || ONE_WORD_BRANDS.has(singular(raw))) return [raw]
  const best: ({ fit: number; pieces: string[] } | null)[] = [{ fit: 0, pieces: [] }]
  for (let end = 1; end <= raw.length; end++) {
    best[end] = null
    for (let start = Math.max(0, end - 14); start < end; start++) {
      const before = best[start]
      if (!before) continue
      const piece = raw.slice(start, end)
      const fit = start === 0 && (STORE_BRANDS.has(piece) || ONE_WORD_BRANDS.has(singular(piece))) ? 0.9 : pieceFit(piece)
      if (fit < 0.6) continue
      // Every letter counts, and each cut costs.
      const all = before.fit + fit * piece.length - 0.5
      if (all > (best[end]?.fit ?? 0)) best[end] = { fit: all, pieces: [...before.pieces, piece] }
    }
  }
  const pieces = best[raw.length]?.pieces ?? []
  // Pieces that are all cut off themselves could be anything.
  return pieces.some((piece) => pieceFit(piece) >= 0.9 && !SIZE.test(piece)) ? pieces : [raw]
}

const isSize = (word: string) => SIZE.test(word) || SIZE_WORDS.has(word)

/** The words that say what a thing is; sizes and counts are left out. */
function wordsOf(text: string): Word[] {
  const raw = cleanReceiptText(text).toLowerCase()
    .replace(/\bhalf (?=gal)/g, '')
    .replace(/\bwh(?:ole|l) wht\b/g, 'whole wheat')
    // Percentages are kinds of milk, not sizes.
    .replace(/\b(\d+) ?(?:pct|percent)\b/g, '$1%')
    .split(' ')
    .filter((word) => word && !isSize(word))
    // A digit read inside a word: "m1lk".
    .map((word) => /^[a-z]+[015][a-z]+$/.test(word) ? word.replace('0', 'o').replace('1', 'i').replace('5', 's') : word)
    // "vic2pksauce"
    .flatMap((word) => /[a-z]{3}/.test(word) && /\d/.test(word) && !word.endsWith('%')
      ? (word.match(/\d+(?:oz|pk|ct|lb|z|g)?|[a-z]+/g) ?? [word]) : word)
    .flatMap((word) => /^[a-z]{6,}$/.test(word) ? runTogether(word) : word)
    // Short for several words: "oj". Of one with other meanings too, these are not the usual.
    .flatMap((word) => {
      const [first] = KNOWN.get(word) ?? KNOWN.get(singular(word)) ?? []
      return first?.includes(' ') ? first.split(' ') : word
    })
    .filter((word) => !isSize(word))
  const texts = raw.map(singular)
  const branded = brandWords(texts)
  return texts.map((word, i) => ({ text: word, brand: branded[i]!, ...meaningsOf(raw[i]!) }))
}

// ---- One word against another ----

interface Fit {
  fit: number
  /** Can only be this word. */
  firm: boolean
  /** And so without any other word to go by. */
  alone: boolean
}

/** A receipt's word against an item's, either of which may be the shortened one. */
function compare(line: Word, name: Word): Fit | null {
  if (line.text === name.text) return { fit: 1, firm: true, alone: true }
  // "Straw" is a thing of its own, but also how strawberries are cut off.
  if (line.text === 'straw' && name.text === 'strawberry') return { fit: 0.5, firm: false, alone: false }
  const bothWhole = WORDS.has(line.text) && WORDS.has(name.text)
  if (bothWhole) return null
  if (oneOff(line.text, name.text)) return { fit: 0.9, firm: true, alone: true }

  let best = { fit: 0, word: '' }
  for (const [word, fit] of line.means) {
    const both = fit * (name.means.get(word) ?? 0)
    if (both > best.fit) best = { fit: both, word }
  }
  // A word of the household's own that no list has.
  if (name.means.size === 0 || !WORDS.has(name.text)) {
    const own = WORDS.has(line.text) ? 0 : shorteningOf(line.text, name.text)
    if (own > best.fit) best = { fit: own, word: name.text }
  }
  if (best.fit < 0.6) return null
  /** The likeliest other thing that the shorter of the two could be. */
  const short = WORDS.has(line.text) ? name : line
  let other = 0
  for (const [word, fit] of short.means) if (word !== best.word && fit > other) other = fit
  const fit = short.means.get(best.word) ?? best.fit
  // A household that writes "Parm" means the usual thing by it.
  if (short === name && KNOWN.get(name.text)?.[0] === best.word) other = 0
  if (other >= fit + CLOSE) return { fit: 0.5, firm: false, alone: false }
  // The start of a word is a short form on a receipt; in a list it may be a word not known here.
  const listed = KNOWN.has(short.text) || short === line
  const firm = listed && !line.guessed && best.fit >= FIRM && other <= fit - CLOSE
  // Three letters may be the start of many a word.
  return { fit: best.fit, firm, alone: firm && (KNOWN.has(short.text) || short.text.length > 3) }
}

// ---- A line against an item ----

export interface NamedItem { id: string; name: string }
/** The one item a line surely is, or up to three it may be, likeliest first. */
export interface Found { itemId: string | null; likely: string[]; /** Not said in the item's own words. */ shortened: boolean }

interface Known { id: string; /** Its words, and those of its other names. */ names: Word[][] }

function known(item: NamedItem): Known {
  const words = wordsOf(item.name)
  const names = [words]
  for (const same of SAME) {
    for (const name of same) {
      const place = words.findIndex((_word, i) => at(words.map((word) => word.text), i, name))
      if (place < 0) continue
      for (const other of same) {
        if (other === name) continue
        const said = other.map((text): Word => ({ text, brand: false, ...meaningsOf(text) }))
        names.push([...words.slice(0, place), ...said, ...words.slice(place + name.length)])
      }
      break
    }
  }
  return { id: item.id, names }
}

/** Words that tell little about what a thing is. */
const COLORS = new Set(['black', 'white', 'red', 'yellow', 'green', 'brown', 'blue', 'frozen', 'sweet', 'paper', 'baby'])
/** Single letters that say nothing; any other may be all that is left of a word. */
const SPECKS = new Set([...'adnoswx'])
const MEATS = new Set(['chicken', 'beef', 'pork', 'turkey', 'lamb', 'fish', 'salmon', 'shrimp', 'sausage'])
const isLight = (word: string) => DESCRIBES.has(word) || COLORS.has(word) || /^\d+%$/.test(word)

/** What a word most likely means, if it is one thing and not several. */
function meaning(word: Word): string | null {
  let [best, next, text] = [0, 0, null as string | null]
  for (const [full, fit] of word.means) {
    if (fit > best) [next, best, text] = [best, fit, full]
    else if (fit > next) next = fit
  }
  return best >= FIRM && next <= best - CLOSE ? text : null
}

interface Score { sure: number; likely: number; shortened: boolean }

function score(line: Word[], name: Word[]): Score {
  const none = { sure: 0, likely: 0, shortened: false }
  const own = name.filter((word) => !word.brand)
  const wanted = own.length ? own : name
  if (!wanted.length) return none
  const left = new Set(line)
  const found = new Map<Word, Fit & { by: Word }>()
  for (const word of wanted) {
    let best: (Fit & { by: Word }) | null = null
    for (const by of left) {
      const fit = compare(by, word)
      if (fit && (!best || fit.fit > best.fit)) best = { ...fit, by }
    }
    if (!best) continue
    found.set(word, best)
    left.delete(best.by)
  }
  if (!found.size) return none

  // A brand, a description, or a sign that means nothing by itself, leaves it the same thing.
  const allowed = new Set(wanted.flatMap((word) => [word.text, ...word.means.keys()].flatMap((one) => DESCRIBES_ONLY.get(one) ?? [])))
  const says = (word: string) => DESCRIBES.has(word) || allowed.has(word)
  const harmless = (word: Word) => {
    if (word.brand || SPECKS.has(word.text) || /^\d+%?$/.test(word.text) || says(word.text)) return true
    const best = Math.max(0, ...word.means.values())
    if (best >= 0.6) {
      return [...word.means].every(([full, fit]) => fit <= best - CLOSE || says(full))
    }
    return word.text.length > 3 && [...ONE_WORD_BRANDS].some((brand) => shorteningOf(word.text, brand) >= 0.76)
  }
  const strange = [...left].filter((word) => !harmless(word))
  const fits = [...found.values()]
  const total = fits.reduce((sum, { fit }) => sum + fit, 0)

  const firm = [...found].filter(([, fit]) => fit.firm)
  /** Another product that the same letters would make with the words around them. */
  const taken = [...found].some(([word, fit]) => !fit.firm && [...fit.by.means].some(([other, how]) =>
    other !== word.text && how >= fit.fit - CLOSE && firm.some(([, { by }]) => 
      EASILY_TAKEN.has(`${meaning(by)} ${other}`) || EASILY_TAKEN.has(`${other} ${meaning(by)}`))))
  const leaned = (found.size > 1 ? found.size === firm.length : fits[0]!.alone) ||
    found.size > 1 && firm.some(([word]) => !DESCRIBES.has(word.text))
  const sure = found.size === wanted.length && !strange.length && leaned && !taken && fits.every(({ fit }) => fit >= 0.6)

  // How much of each side is accounted for, light words counting less.
  const weigh = (word: Word) => isLight(meaning(word) ?? word.text) ? 0.3 : 1
  const missing = wanted.filter((word) => !found.has(word))
  const got = [...found].reduce((sum, [word, { fit }]) => sum + weigh(word) * fit, 0)
  const all = wanted.reduce((sum, word) => sum + weigh(word), 0)
  const extra = strange.reduce((sum, word) => sum + (meaning(word) === null ? 0.5 : weigh(word)), 0)
  const heavy = [...found.keys()].some((word) => weigh(word) === 1) || found.size === wanted.length
  const other = strange.some((word) => meaning(word) !== null && weigh(word) === 1)
  // The last thing named is what it is: tomato sauce is sauce, and rotisserie chicken is chicken.
  const head = line.findLast((word) => !harmless(word) || fits.some(({ by }) => by === word))
  const isHead = head !== undefined && fits.some(({ by }) => by === head)
  const plausible = heavy && (!other || (!missing.length && (isHead || wanted.length > 1)))
  // Milk is not milk chocolate, but chicken may well be the chicken breast.
  const apart = missing.includes(wanted.at(-1)!) && !strange.length &&
    fits.every(({ by }) => WORDS.has(by.text) && !MEATS.has(by.text))
  return {
    sure: sure ? wanted.length * 100 + total / found.size : 0,
    likely: plausible && !apart ? (got / all) * (got / (got + extra)) : 0,
    shortened: fits.some(({ fit }) => fit < 1),
  }
}

const MOST_LIKELY = 3

function find(line: Word[], items: Known[]): Found {
  let best = 0
  let second = 0
  let found: Found = { itemId: null, likely: [], shortened: false }
  const likely: { id: string; points: number }[] = []
  for (const { id, names } of items) {
    let top: Score = { sure: 0, likely: 0, shortened: false }
    for (const name of names) {
      const one = score(line, name)
      if (one.sure > top.sure || (one.sure === top.sure && one.likely > top.likely)) top = one
    }
    if (top.sure > best) {
      second = best
      best = top.sure
      found = { itemId: id, likely: [], shortened: top.shortened }
    } else if (top.sure > second) second = top.sure
    const points = top.sure ? 1 + top.sure : top.likely
    if (points >= 0.3) likely.push({ id, points })
  }
  // Two that fit as well as one another are none.
  if (best > 0 && best - second >= 0.04) return found
  likely.sort((a, b) => b.points - a.points)
  return { itemId: null, likely: likely.slice(0, MOST_LIKELY).map(({ id }) => id), shortened: false }
}

/** For each receipt text, the item it surely is, or the likeliest ones. */
export function findItems(texts: string[], items: NamedItem[]): Found[] {
  const all = items.map(known)
  return texts.map((text) => find(wordsOf(text), all))
}

// ---- A name to read ----

const plural = (word: string) => /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies`
  : /(?:s|x|ch|sh|[^aeio]o)$/.test(word) && word !== 'avocado' ? `${word}es` : `${word}s`

/** A printed word in full, or null if it is not known what it is short for. */
function spelledOut(raw: string): string | null {
  const text = singular(raw)
  if (WORDS.has(text) || ONE_WORD_BRANDS.has(text)) return null
  const word = { text, brand: false, ...meaningsOf(raw) }
  const full = (KNOWN.get(raw) ?? KNOWN.get(text))?.[0] ?? (raw.length > 3 && !word.guessed ? meaning(word) : null)
  // The "s" of "bnns" is no letter of "banana", as that of "chs" is of "cheese".
  return full && raw.endsWith('s') && !full.endsWith('s') && !thinned(raw, full) ? plural(full) : full
}

/** What a new item made of a receipt line is called: "Whole milk" for "WHL MLK 1G". */
export function readableName(text: string): string {
  const name = tidyName(text)
  const printed = name === name.toUpperCase()
  let words = name.split(' ').map((word) => ({ word, bare: word.toLowerCase().replace(/[^a-z0-9%]/g, '') }))
  if (printed) {
    const said = words.filter(({ word, bare }) =>
      bare && !SIZE.test(bare) && !(isSize(bare) && !['and', 'the', 'of', 'with', 'in'].includes(bare)) && !/^\d+\/\d+$/.test(word))
    while (said.length > 1 && STORE_BRANDS.has(said[0]!.bare)) said.shift()
    if (said.length) words = said
  }
  const parts = words.flatMap(({ word, bare }) => {
    const pieces = printed && /^[a-z]{6,}$/.test(bare) ? runTogether(bare) : [bare]
    if (pieces.length < 2) return { word, bare }
    return pieces.filter((piece, i) => !SIZE.test(piece) && !(i === 0 && STORE_BRANDS.has(piece)))
      .map((piece) => ({ word: piece.toUpperCase(), bare: piece }))
  })
  const full = parts.map(({ word, bare }, i) => {
    const long = bare === 'wht' && parts[i - 1]?.bare.startsWith('wh') ? 'wheat' : spelledOut(bare)
    if (long === null) return printed ? word.toLowerCase() : word
    const last = parts.slice(i + 1).every((after) => DESCRIBES.has(spelledOut(after.bare) ?? after.bare))
    return last && BY_THE_PIECE.has(long) ? plural(long) : long
  }).join(' ')
  return full.charAt(0).toUpperCase() + full.slice(1)
}
