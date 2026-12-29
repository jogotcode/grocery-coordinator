import { useEffect, useState } from 'react'
import type { Item } from '../../shared/types.js'

/** The drawings from the approved screens, all on a 160x120 canvas. */
const DRAWINGS = {
  bananas: (
    <>
      <g transform="translate(-9 6)">
        <path d="M50 24 C36 60 58 100 116 98 C122 97 122 90 117 88 C84 84 66 60 64 24 Z" fill="#D9A92F" />
        <path d="M50 24 C36 60 58 100 116 98 C122 97 122 90 117 88 C84 84 66 60 64 24 Z" fill="#E8BE45" transform="rotate(-17 57 24)" />
        <path d="M50 24 C36 60 58 100 116 98 C122 97 122 90 117 88 C84 84 66 60 64 24 Z" fill="#F3D064" transform="rotate(-34 57 24)" />
        <path d="M50 12 L62 10 L68 28 L49 30 Z" fill="#7A5A2B" />
      </g>
    </>
  ),
  avocados: (
    <>
      <ellipse cx="102" cy="68" rx="29" ry="37" transform="rotate(24 102 68)" fill="#33502F" />
      <path d="M62 16 C78 16 80 38 90 56 C102 80 88 106 62 106 C36 106 22 80 34 56 C44 38 46 16 62 16 Z" fill="#4C6B3A" />
      <path d="M62 23 C73 23 75 42 84 59 C94 80 82 99 62 99 C42 99 30 80 40 59 C49 42 51 23 62 23 Z" fill="#DCE3A0" />
      <circle cx="62" cy="75" r="15" fill="#7B4F2E" />
      <circle cx="57" cy="70" r="4" fill="#9C6B45" />
    </>
  ),
  lemons: (
    <>
      <ellipse cx="104" cy="70" rx="33" ry="25" transform="rotate(-18 104 70)" fill="#DDB32E" />
      <path d="M20 66 C24 60 28 60 32 54 C42 36 74 34 88 54 C92 60 98 62 101 68 C97 74 92 74 88 80 C74 100 42 98 32 80 C28 74 23 74 20 66 Z" fill="#F0CE4E" />
      <path d="M42 58 C48 50 58 47 66 48" fill="none" stroke="#F9E69A" strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  cleaner: (
    <>
      <path d="M62 48 H98 C104 60 106 66 106 78 V106 Q106 112 100 112 H60 Q54 112 54 106 V78 C54 66 56 60 62 48 Z" fill="#A9CBD6" />
      <rect x="54" y="74" width="52" height="24" fill="#F7FAFA" />
      <rect x="64" y="82" width="32" height="3" rx="1.5" fill="#5E8FA0" />
      <rect x="70" y="88" width="20" height="3" rx="1.5" fill="#5E8FA0" />
      <rect x="70" y="34" width="20" height="15" fill="#5E8FA0" />
      <path d="M50 10 H92 Q100 10 100 18 V34 H66 V24 H50 Z" fill="#3F7285" />
      <path d="M66 32 C64 42 58 46 52 48 L50 43 C56 40 58 36 58 24 H66 Z" fill="#5E8FA0" />
    </>
  ),
  'trash bags': (
    <>
      <path d="M80 38 C64 12 52 14 56 24 C60 32 70 36 80 38 C96 12 108 14 104 24 C100 32 90 36 80 38 Z" fill="#8A95A3" />
      <path d="M74 36 H86 C108 48 122 74 120 100 Q119 111 108 111 H52 Q41 111 40 100 C38 74 52 48 74 36 Z" fill="#6C7785" />
      <path d="M66 56 C58 68 54 80 54 94 M94 56 C100 66 104 76 105 88" fill="none" stroke="#8A95A3" strokeWidth="3" strokeLinecap="round" />
      <rect x="72" y="33" width="16" height="7" rx="3.5" fill="#B9443F" />
    </>
  ),
  'paper towels': (
    <>
      <path d="M50 24 H104 V96 C104 106 50 106 50 96 Z" fill="#FBFBF8" />
      <path d="M104 24 V96 C104 100 97 103 88 103.5 V30 Z" fill="#DADFE0" />
      <path d="M104 40 H122 V104 H104 Z" fill="#EDF0EF" />
      <ellipse cx="77" cy="24" rx="27" ry="9" fill="#E7EAE9" />
      <ellipse cx="77" cy="24" rx="9" ry="3.5" fill="#A98B62" />
    </>
  ),
  milk: (
    <>
      <path d="M54 40 L64 20 H96 L106 40 V106 Q106 110 102 110 H58 Q54 110 54 106 Z" fill="#FBFBF8" />
      <path d="M64 10 H96 V22 H64 Z" fill="#7FA6BF" />
      <path d="M54 40 L64 20 H96 L106 40 Z" fill="#DDE6EA" />
      <rect x="54" y="62" width="52" height="30" fill="#7FA6BF" />
      <circle cx="80" cy="77" r="8" fill="#FBFBF8" />
    </>
  ),
  eggs: (
    <>
      <ellipse cx="50" cy="60" rx="17" ry="23" fill="#E9CDAE" />
      <ellipse cx="110" cy="60" rx="17" ry="23" fill="#E9CDAE" />
      <ellipse cx="80" cy="57" rx="18" ry="25" fill="#F3DFC8" />
      <path d="M24 66 H136 L128 98 Q127 102 122 102 H38 Q33 102 32 98 Z" fill="#8B9490" />
      <path d="M24 66 H136 L134 74 H26 Z" fill="#A5ADA9" />
    </>
  ),
  butter: (
    <>
      <path d="M34 56 L56 42 H128 L108 56 Z" fill="#F8E7A6" />
      <path d="M34 56 H108 V88 H34 Z" fill="#F1D67C" />
      <path d="M108 56 L128 42 V74 L108 88 Z" fill="#DDBB55" />
      <path d="M62 56 L84 42 H128 V74 L108 88 H62 Z" fill="#F4F5F2" />
      <path d="M108 56 L128 42 V74 L108 88 Z" fill="#D5DBDA" />
      <path d="M62 56 L84 42 H128 L108 56 Z" fill="#E6EAE9" />
    </>
  ),
}

export type DrawingName = keyof typeof DRAWINGS

/** The words that call for each drawing, singular. */
const WORDS: [string, DrawingName][] = [
  ['banana', 'bananas'], ['avocado', 'avocados'], ['lemon', 'lemons'], ['cleaner', 'cleaner'],
  ['trash bag', 'trash bags'], ['paper towel', 'paper towels'], ['milk', 'milk'], ['egg', 'eggs'],
  ['butter', 'butter'],
]

/** "Peanut butter" and the like are not butter. */
const NOT_BUTTER = / (\p{L}*nut|almond|cashew|pistachio|pecan|sunflower|seed|apple|cocoa|shea|cookie|body) butter$/u

/** The end of a name says what the thing is: whole words, ignoring case and plurals. */
export function drawingFor(name: string): DrawingName | null {
  const words = (name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.replace(/s$/, ''))
  const text = ` ${words.join(' ')}`
  if (NOT_BUTTER.test(text)) return null
  return WORDS.find(([word]) => text.endsWith(` ${word}`))?.[1] ?? null
}

export function Drawing({ name }: { name: DrawingName }) {
  return <svg viewBox="0 0 160 120" aria-hidden="true" data-drawing={name}>{DRAWINGS[name]}</svg>
}

/** The member's photo, else a drawing that fits the name, else its first letter. */
export function ItemPicture({ item }: { item: Pick<Item, 'name' | 'photoUrl'> }) {
  if (item.photoUrl) return <img src={item.photoUrl} alt="" />
  const drawing = drawingFor(item.name)
  if (drawing) return <Drawing name={drawing} />
  return <span className="letter" aria-hidden="true">{Array.from(item.name)[0]?.toUpperCase()}</span>
}

/** An address for a picture still only on this device. */
export function useBlobUrl(blob: Blob | null): string | null {
  const [shown, setShown] = useState<{ blob: Blob; url: string } | null>(null)
  useEffect(() => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    setShown({ blob, url })
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return shown && shown.blob === blob ? shown.url : null
}
