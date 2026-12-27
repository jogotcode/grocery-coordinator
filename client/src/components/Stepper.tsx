import { IconButton } from '../ui.js'

/** Minus, the number, plus. At 0 or 999 a button stays focusable and does nothing. */
export function Stepper({ quantity, onStep, minusLabel, plusLabel }: {
  quantity: number
  onStep(delta: number): void
  minusLabel: string
  plusLabel: string
}) {
  return (
    <div className="stepper">
      <IconButton label={minusLabel} icon="minus" aria-disabled={quantity <= 0}
        onClick={() => { if (quantity > 0) onStep(-1) }} />
      <span className="stepper-number" aria-live="polite">{quantity}</span>
      <IconButton label={plusLabel} icon="plus" filled aria-disabled={quantity >= 999}
        onClick={() => { if (quantity < 999) onStep(1) }} />
    </div>
  )
}
