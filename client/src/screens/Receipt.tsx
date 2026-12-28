import type { Draft } from '../draft.js'
import type { Scan } from '../scan.js'
import { Heading, Shell } from '../ui.js'

export function Receipt(_props: { scan: Scan; draft: Draft }) {
  return (
    <Shell active="scan" focused tiles>
      <Heading>Check your receipt</Heading>
    </Shell>
  )
}
