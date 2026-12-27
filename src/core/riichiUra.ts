import type { SeatView } from './algorithm'
import { doraFromIndicator, HONOR, inTileSet, type TileId } from './tiles'

interface IndicatorOutcome {
  han: number
  probability: number
  /** One feasible set from this equal-han class, for the ordinary native scorer. */
  indicators: TileId[]
}

const NONE = [{ han: 0, probability: 1, indicators: [] }]

/** Public exchangeable-indicator prior, conditional on this particular tile completing the hand.
 * Draw distinct physical copies without replacement. Nothing reads the wall or a hidden hand.
 * A collection of indicators only affects scoring through its bonus-han sum, even when two
 * decompositions exchange places at a payment limit. */
export function uraOutcomes(
  view: Pick<SeatView, 'hand' | 'melds' | 'nuki' | 'sanma' | 'doraIndicators'>,
  unseen: Uint8Array,
  winTile: TileId,
): readonly IndicatorOutcome[] {
  const slots = view.doraIndicators.length
  if (!slots || slots > 5 || !unseen[winTile]) return NONE
  const held = Uint8Array.from(view.hand.counts)
  held[winTile]++
  for (const meld of view.melds) for (const t of meld.tiles) held[t.id]++
  if (view.sanma) held[HONOR + 3] += view.nuki

  // Each bucket needs its number of physical copies and at most five example indicators,
  // not every possible reveal (a full five-indicator enumeration is millions of sets).
  const buckets = new Map<number, { n: number; examples: TileId[] }>()
  let pool = 0
  for (let id = 0; id < unseen.length; id++) {
    const n = unseen[id] - Number(id === winTile)
    if (!inTileSet(id, view.sanma) || n <= 0) continue
    const han = held[doraFromIndicator(id, view.sanma)]
    const bucket = buckets.get(han) ?? { n: 0, examples: [] }
    for (let i = 0; i < n && bucket.examples.length < slots; i++) bucket.examples.push(id)
    bucket.n += n
    buckets.set(han, bucket)
    pool += n
  }
  if (pool < slots) return NONE // incomplete diagnostic snapshot, not a legal live board
  if (slots === 1)
    return [...buckets].map(([han, { n, examples }]) => ({
      han,
      probability: n / pool,
      indicators: examples,
    }))

  // DP over (indicators taken, total han); descending k prevents reuse of this bucket.
  const masses = Array.from(
    { length: slots + 1 },
    () => new Map<number, { ways: number; indicators: TileId[] }>(),
  )
  masses[0].set(0, { ways: 1, indicators: [] })
  for (const [bonus, { n, examples }] of buckets) {
    for (let k = slots - 1; k >= 0; k--) {
      for (const [prior, source] of masses[k]) {
        let choose = 1
        for (let take = 1; take <= Math.min(n, slots - k); take++) {
          choose = (choose * (n - take + 1)) / take
          const han = prior + take * bonus
          const dest = masses[k + take]
          const old = dest.get(han)
          if (old) old.ways += source.ways * choose
          else
            dest.set(han, {
              ways: source.ways * choose,
              indicators: [...source.indicators, ...examples.slice(0, take)],
            })
        }
      }
    }
  }
  const final = masses[slots]
  const total = [...final.values()].reduce((s, { ways }) => s + ways, 0)
  return [...final].map(([han, { ways, indicators }]) => ({
    han,
    probability: ways / total,
    indicators,
  }))
}
