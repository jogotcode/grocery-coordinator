/**
 * Reads the words on a photo of a receipt, on this device. The reader (tesseract.js) and its files
 * come from the app itself, and only when first asked for. The photo is not sent or kept.
 */
import { parseReceipt } from '../../shared/receipt.js'
import { localDay } from './days.js'
import { OCR_DIR } from './ocrFiles.js'
import { cleanPixels, mayBeTurned, textSize } from './receiptImage.js'

const UNREADABLE = 'That picture could not be read. Try another photo.'
const NOT_STARTED = 'The receipt reader could not start. Check your connection and try again.'
const STOPPED = 'Reading the receipt did not work. Close other apps and try again.'
const CANNOT = 'This browser cannot read receipts. Type the lines in instead.'
/** For a photo with no words at all, and for one with words but no prices. */
export const NO_PRICES = 'No prices could be read. Try again in better light with the whole receipt flat, or type it in.'
/** Silence this long means the reader is not coming back, even on a slow connection. */
const PATIENCE_MS = 120_000

/** The browser's own decoder, turned the way the camera says. An <img> reads what the first cannot. */
async function decode(photo: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(photo, { imageOrientation: 'from-image' })
  } catch {
    const url = URL.createObjectURL(photo)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

/** Letters are read best, and camera noise averaged away, with the receipt about this wide. */
const RECEIPT_WIDTH = 800

/** Only the receipt, with some white round it, shrunk if it is wider than the reader likes. */
function fitReceipt(picture: HTMLCanvasElement, paper: ReturnType<typeof cleanPixels>): HTMLCanvasElement {
  const found = paper.width < picture.width || paper.height < picture.height
  const scale = found ? Math.min(1, RECEIPT_WIDTH / paper.width) : 1
  const margin = Math.round(RECEIPT_WIDTH / 40)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(paper.width * scale) + 2 * margin
  canvas.height = Math.round(paper.height * scale) + 2 * margin
  const context = canvas.getContext('2d')!
  context.fillStyle = '#FFFFFF'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, paper.left, paper.top, paper.width, paper.height,
    margin, margin, canvas.width - 2 * margin, canvas.height - 2 * margin)
  return canvas
}

/** Turned this many degrees clockwise, sized for text, grey, with the light evened out. */
async function prepare(photo: Blob, turn: number): Promise<Blob> {
  try {
    const picture = await decode(photo)
    const sideways = turn % 180 !== 0
    const { width, height } = textSize(
      sideways ? picture.height : picture.width, sideways ? picture.width : picture.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.fillStyle = '#FFFFFF'
    context.fillRect(0, 0, width, height)
    context.imageSmoothingQuality = 'high'
    const [across, down] = sideways ? [height, width] : [width, height]
    context.translate(width / 2, height / 2)
    context.rotate(turn * Math.PI / 180)
    context.drawImage(picture, -across / 2, -down / 2, across, down)
    if ('close' in picture) picture.close()
    const pixels = context.getImageData(0, 0, width, height)
    const paper = cleanPixels(pixels.data, width, height)
    context.putImageData(pixels, 0, 0)
    const text = fitReceipt(canvas, paper)
    const ready = await new Promise<Blob | null>((done) => text.toBlob(done, 'image/png'))
    // An empty canvas lets its memory go, which iPhones are short of.
    canvas.width = canvas.height = text.width = text.height = 0
    if (ready) return ready
  } catch {
    // Said below.
  }
  throw new Error(UNREADABLE)
}

/** How far along each stage of the reader starts, and how much of the whole it is. */
const STAGES: Record<string, [from: number, share: number]> = {
  'loading tesseract core': [0.02, 0.13],
  'initializing tesseract': [0.15, 0.05],
  'loading language traineddata': [0.2, 0.1],
  'initializing api': [0.3, 0.05],
}

/**
 * The turns tried, in order, and each reading's part of the progress. The first is all that most
 * photos need; the rest are for one taken sideways or upside down, which reads as nonsense.
 */
const TURNS: [turn: number, from: number, share: number][] = [
  [0, 0.35, 0.4], [90, 0.75, 0.08], [270, 0.83, 0.08], [180, 0.91, 0.08],
]

/**
 * `createWorker` hands the worker over only once it has loaded, and never does if loading fails.
 * The browser's worker is caught as it is made, so that it can be ended at any time.
 */
function catchWorker<T>(start: () => T): { started: T; end: () => void } {
  const Real = globalThis.Worker
  let made: Worker | undefined
  globalThis.Worker = class extends Real {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options)
      made = this
    }
  }
  try {
    return { started: start(), end: () => made?.terminate() }
  } finally {
    globalThis.Worker = Real
  }
}

export async function readReceiptPhoto(
  photo: Blob,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted()
  // iPhones in Lockdown Mode have no WebAssembly, and would be left waiting.
  if (typeof WebAssembly === 'undefined') throw new Error(CANNOT)
  let furthest = 0
  const report = (fraction: number) => {
    if (fraction > furthest && !signal?.aborted) onProgress(furthest = Math.min(1, fraction))
  }

  const upright = await prepare(photo, 0)
  signal?.throwIfAborted()

  /** Rejects when the person gives up, or the reader fails or falls silent. */
  let fail!: (reason: unknown) => void
  const failed = new Promise<never>((_done, reject) => { fail = reject })
  failed.catch(() => {})
  let failure = NOT_STARTED
  const giveUp = () => fail(signal!.reason)
  signal?.addEventListener('abort', giveUp)
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => fail(new Error(failure)), PATIENCE_MS)
  }

  let end = () => {}
  /** The part of the progress that the reading under way fills. */
  let [, from, share] = TURNS[0]!
  try {
    wait()
    const { default: tesseract } = await Promise.race([import('tesseract.js'), failed])
    // Whole addresses: a worker would read a relative one from its own folder.
    const folder = new URL(import.meta.env.BASE_URL + OCR_DIR, document.baseURI).href
    const worker = catchWorker(() => tesseract.createWorker('eng', tesseract.OEM.LSTM_ONLY, {
      workerPath: `${folder}worker.min.js`,
      // A worker started from a blob: address would need a looser content security policy.
      workerBlobURL: false,
      corePath: folder.slice(0, -1),
      langPath: folder.slice(0, -1),
      // Other sites on the same host may use this reader too, and keep their data by this name.
      cachePath: 'grocery-coordinator',
      logger: ({ status, progress }) => {
        wait()
        const stage = status === 'recognizing text' ? [from, share] as const : STAGES[status]
        if (stage) report(stage[0] + stage[1] * progress)
      },
      errorHandler: () => fail(new Error(failure)),
    }))
    end = worker.end
    // If the worker could not be caught, this still ends it once it has loaded.
    worker.started.then((one) => {
      end = () => { worker.end(); void one.terminate() }
    }, () => {})

    const reader = await Promise.race([worker.started, failed])
    failure = STOPPED
    await Promise.race([
      // One block, so that a name and the price far to its right stay on one row.
      reader.setParameters({ tessedit_pageseg_mode: tesseract.PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' }),
      failed,
    ])
    let best = { text: '', lines: 0 }
    for (const [turn, start, part] of TURNS) {
      from = start
      share = part
      wait()
      const picture = turn ? await Promise.race([prepare(photo, turn), failed]) : upright
      signal?.throwIfAborted()
      const { data } = await Promise.race([reader.recognize(picture, { rotateAuto: true }), failed])
      signal?.throwIfAborted()
      const { length } = parseReceipt(data.text, localDay()).lines
      if (length > best.lines) best = { text: data.text, lines: length }
      // Read the right way up: there is no need to turn it.
      if (!turn && !mayBeTurned(length, data.confidence)) break
    }
    if (!best.lines) throw new Error(NO_PRICES)
    report(1)
    return best.text
  } catch (err) {
    if (signal?.aborted) throw signal.reason
    // The library's own errors are not sentences for people.
    const ours = err instanceof Error && [NO_PRICES, NOT_STARTED, STOPPED, UNREADABLE].includes(err.message)
    throw ours ? err : new Error(failure)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', giveUp)
    end()
  }
}
