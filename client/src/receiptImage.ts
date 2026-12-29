/** Gets a photo of a receipt ready for the text reader. Plain arithmetic on the pixels. */

/** Printed letters are read best when a phone photo is about this long on its longer side. */
const LONGEST = 2400
const SHORTEST = 1600
const MOST_ENLARGED = 2

export function textSize(width: number, height: number) {
  const longest = Math.max(width, height)
  const scale = longest > LONGEST ? LONGEST / longest : Math.max(1, Math.min(MOST_ENLARGED, SHORTEST / longest))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** The value that `share` of the counted pixels are at or under. */
function percentile(counts: Uint32Array, total: number, share: number) {
  let seen = 0
  for (let value = 0; value < 256; value++) {
    seen += counts[value]!
    if (seen >= total * share) return value
  }
  return 255
}

/** How bright the lighter pixels of each square of the picture are: mostly the paper's brightness. */
function squareLight(gray: Uint8Array, width: number, height: number, cell: number, columns: number, rows: number) {
  const found = new Uint8Array(columns * rows)
  const counts = new Uint32Array(256)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      counts.fill(0)
      let total = 0
      for (let y = row * cell; y < Math.min(height, (row + 1) * cell); y++) {
        for (let x = column * cell; x < Math.min(width, (column + 1) * cell); x++, total++) counts[gray[y * width + x]!]!++
      }
      found[row * columns + column] = percentile(counts, total, 0.9)
    }
  }
  return found
}

/** The value that best splits these into a dark group and a light one (Otsu), and the groups' means. */
function split(values: Uint8Array) {
  const sorted = [...values].sort((a, b) => a - b)
  const sum = sorted.reduce((all, value) => all + value, 0)
  let best = { at: 0, dark: 0, light: 0, spread: -1 }
  let below = 0
  for (let n = 1; n < sorted.length; n++) {
    below += sorted[n - 1]!
    const dark = below / n
    const light = (sum - below) / (sorted.length - n)
    const spread = n * (sorted.length - n) * (light - dark) ** 2
    if (spread > best.spread) best = { at: (sorted[n - 1]! + sorted[n]!) / 2, dark, light, spread }
  }
  return best
}

/** The squares reached from `start` through neighbours that are `open`. */
function reach(start: number[], open: (square: number) => boolean, columns: number, rows: number) {
  const seen = new Set(start)
  for (const square of seen) {
    const column = square % columns
    for (const next of [
      column > 0 ? square - 1 : -1, column < columns - 1 ? square + 1 : -1,
      square - columns, square + columns,
    ]) {
      if (next >= 0 && next < columns * rows && !seen.has(next) && open(next)) seen.add(next)
    }
  }
  return seen
}

/**
 * Which squares are the receipt: the largest light patch, with what it surrounds. All of them when
 * nothing clearly darker lies around it.
 */
function findPaper(found: Uint8Array, columns: number, rows: number) {
  const paper = new Uint8Array(columns * rows).fill(1)
  const { at, dark, light } = split(found)
  if (light - dark < 50 || dark > light * 0.6) return { paper, table: 0 }
  let largest = new Set<number>()
  const done = new Set<number>()
  for (let square = 0; square < found.length; square++) {
    if (done.has(square) || found[square]! <= at) continue
    const patch = reach([square], (next) => found[next]! > at, columns, rows)
    for (const one of patch) done.add(one)
    if (patch.size > largest.size) largest = patch
  }
  if (largest.size < found.length * 0.08) return { paper, table: 0 }
  const edge = [...found.keys()].filter((square) =>
    !largest.has(square) && (square < columns || square >= found.length - columns || square % columns === 0 || square % columns === columns - 1))
  for (const square of reach(edge, (next) => !largest.has(next), columns, rows)) paper[square] = 0
  return { paper, table: dark }
}

/**
 * Makes white everything that is not the receipt. In the squares along its edge, table is what is
 * much darker than the paper there and joins the outside; print is fenced off by paper.
 */
function whitenTable(
  gray: Uint8Array, width: number, height: number, cell: number, columns: number,
  found: Uint8Array, paper: Uint8Array, table: number,
) {
  const squareOf = (i: number) => Math.floor(Math.floor(i / width) / cell) * columns + Math.floor((i % width) / cell)
  const outside = new Uint8Array(gray.length)
  const queue = new Int32Array(gray.length)
  let end = 0
  for (let i = 0; i < gray.length; i++) {
    if (!paper[squareOf(i)]) {
      outside[i] = 1
      queue[end++] = i
    }
  }
  for (let n = 0; n < end; n++) {
    const i = queue[n]!
    const x = i % width
    for (const next of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (next < 0 || next >= gray.length || outside[next]) continue
      if (gray[next]! < table + (found[squareOf(next)]! - table) * 0.6) {
        outside[next] = 1
        queue[end++] = next
      }
    }
  }
  for (let i = 0; i < gray.length; i++) if (outside[i]) gray[i] = 255
}

/**
 * How bright the paper is around each square: the middle value of the square and its neighbours
 * on the receipt, which ignores odd ones out.
 */
function paperLight(found: Uint8Array, paper: Uint8Array, columns: number, rows: number) {
  // Even with no table found, something very dark is not paper; its grain would look like print.
  const floor = [...found].sort((a, b) => a - b)[Math.floor(found.length * 0.75)]! * 0.35
  const light = new Float32Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const near: number[] = []
      for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
        for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) {
          if (paper[y * columns + x]) near.push(found[y * columns + x]!)
        }
      }
      near.sort((a, b) => a - b)
      light[row * columns + column] = Math.max(1, floor, near[near.length >> 1] ?? 255)
    }
  }
  return light
}

/**
 * Turns RGBA pixels, in place, to grey with even light and full contrast, on white around the
 * receipt. Returns the part of the picture that holds the receipt.
 */
export function cleanPixels(rgba: Uint8ClampedArray, width: number, height: number) {
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (rgba[i * 4]! * 77 + rgba[i * 4 + 1]! * 150 + rgba[i * 4 + 2]! * 29) >> 8
  }

  const cell = Math.max(16, Math.round(Math.min(width, height) / 40))
  const columns = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const found = squareLight(gray, width, height, cell, columns, rows)
  const { paper, table } = findPaper(found, columns, rows)
  if (table) whitenTable(gray, width, height, cell, columns, found, paper, table)
  const light = paperLight(found, paper, columns, rows)
  const counts = new Uint32Array(256)
  for (let y = 0; y < height; y++) {
    const down = Math.min(rows - 1, Math.max(0, (y + 0.5) / cell - 0.5))
    const top = Math.floor(down)
    const bottom = Math.min(rows - 1, top + 1)
    for (let x = 0; x < width; x++) {
      const across = Math.min(columns - 1, Math.max(0, (x + 0.5) / cell - 0.5))
      const left = Math.floor(across)
      const right = Math.min(columns - 1, left + 1)
      const mix = across - left
      const upper = light[top * columns + left]! * (1 - mix) + light[top * columns + right]! * mix
      const lower = light[bottom * columns + left]! * (1 - mix) + light[bottom * columns + right]! * mix
      const paper = upper + (lower - upper) * (down - top)
      const value = Math.min(255, Math.round(gray[y * width + x]! * 255 / paper))
      gray[y * width + x] = value
      counts[value]!++
    }
  }

  const black = percentile(counts, gray.length, 0.01)
  const white = Math.max(black + 1, Math.min(235, percentile(counts, gray.length, 0.7)))
  for (let i = 0; i < gray.length; i++) {
    const value = (gray[i]! - black) * 255 / (white - black)
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = value
    rgba[i * 4 + 3] = 255
  }

  const squares = [...paper.keys()].filter((square) => paper[square])
  const left = Math.min(...squares.map((square) => square % columns)) * cell
  const top = Math.floor(squares[0]! / columns) * cell
  const right = Math.min(width, (Math.max(...squares.map((square) => square % columns)) + 1) * cell)
  const bottom = Math.min(height, (Math.floor(squares.at(-1)! / columns) + 1) * cell)
  return { left, top, width: right - left, height: bottom - top }
}

/** Sideways and upside-down print reads with less confidence than this, out of 100. */
const UNSURE = 50

/** Whether a reading is so poor that the receipt may not have been the right way up. */
export const mayBeTurned = (pricedLines: number, confidence: number) => !pricedLines || confidence < UNSURE
