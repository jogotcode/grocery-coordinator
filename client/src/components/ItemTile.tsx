import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { IconButton } from '../ui.js'

/** The number turns the tile black with minus and plus; with `to`, the picture opens the item. */
export function ItemTile({ id, name, quantity, to, picture, open, onOpen, onClose, onStep, style }: {
  id: string
  name: string
  quantity: number
  to?: string
  picture: ReactNode
  open: boolean
  onOpen(): void
  onClose(): void
  onStep(delta: number): void
  style?: CSSProperties | undefined
}) {
  const tile = useRef<HTMLLIElement>(null)
  const number = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  // The newest one, so that a caller passing a new function each time does not run the effect again.
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })

  useEffect(() => {
    if (!open) {
      if (refocus.current) number.current?.focus()
      refocus.current = false
      return
    }
    tile.current?.querySelector<HTMLButtonElement>('[data-plus]')?.focus()
    // Capture, so the click that opened this tile is already past.
    const click = (event: MouseEvent) => {
      if (!tile.current?.contains(event.target as Node)) close.current()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      refocus.current = true
      close.current()
    }
    document.addEventListener('click', click, true)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('click', click, true)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  if (open) {
    const step = (delta: number) => () => onStep(delta)
    return (
      <li ref={tile} className="tile tile-shape tile-open" style={style} data-id={id}>
        <div className="tile-face">
          <div className="tile-open-name">{name}</div>
          <div className="tile-open-number" data-testid="open-quantity" aria-live="polite">{quantity}</div>
          <div className="tile-open-buttons">
            <IconButton label={`Remove one: ${name}`} icon="minus" onDark
              aria-disabled={quantity <= 0} onClick={step(-1)} />
            <IconButton label={`Add one: ${name}`} icon="plus" onDark data-plus
              aria-disabled={quantity >= 999} onClick={step(1)} />
          </div>
        </div>
      </li>
    )
  }
  const closed = (
    <>
      <span className="tile-picture">{picture}</span>
      <span className="tile-caption">
        <span className="tile-name">{name}</span>
        {/* Holds the number's room, so the name stops short of it. */}
        <span className="tile-number-space" aria-hidden="true">{quantity}</span>
      </span>
    </>
  )
  return (
    <li ref={tile} className="tile" style={style} data-id={id}>
      {to
        ? <Link className="tile-link" to={to} aria-label={name}>{closed}</Link>
        : <div className="tile-link">{closed}</div>}
      <button ref={number} type="button" className="tile-number" onClick={onOpen}
        aria-label={`${name}: ${quantity}, change quantity`}>
        <span>{quantity}</span>
      </button>
    </li>
  )
}
