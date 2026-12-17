import { describe, expect, it } from 'vitest'
import { evaluateDiscards, type DiscardOption } from '../../core/efficiency'
import type { DiscardEv } from '../../core/ev'
import { addTile, createHand, type Hand } from '../../core/hand'
import { NORTH } from '../../core/round'
import { HONOR, parseTenhou, PIN, SOU } from '../../core/tiles'
import { PUSH_EV_BANDS } from '../table/evGrade'
import {
  actionStats,
  applyEvGrade,
  discardDetail,
  efficiencyLogRows,
  efficiencyVerdictSeverity,
  gradeAction,
  handFromSnapshot,
  lostVs,
  type ActionStats,
} from './grade'

function handFrom(tenhou: string): Hand {
  const hand = createHand()
  for (const t of parseTenhou(tenhou)) addTile(hand, t.id)
  return hand
}

/** Builds the `ActionStats` `gradeAction` expects off a real 14-tile hand, through the same
 *  `actionStats` both efficiency routes use — without going through a live match. */
function statsFor(
  hand: Hand,
  kind: ActionStats['kind'],
  discardId: number,
  sanma = false,
  seen = hand.counts.slice(),
): ActionStats {
  return actionStats(
    { hand, seen, ranked: evaluateDiscards(hand, seen, sanma), danger: [] },
    kind,
    discardId,
    sanma,
  )
}

describe('grade', () => {
  describe('lostVs', () => {
    it('counts the whole best-ukeire when yours is a worse shanten', () => {
      const best: DiscardOption = { discard: 0, shanten: 0, ukeireTiles: [], ukeireCount: 10 }
      const worse: DiscardOption = { discard: 1, shanten: 1, ukeireTiles: [], ukeireCount: 3 }
      expect(lostVs(worse, best)).toBe(10)
    })

    it('counts only the ukeire gap when yours ties shanten', () => {
      const best: DiscardOption = { discard: 0, shanten: 0, ukeireTiles: [], ukeireCount: 10 }
      const tied: DiscardOption = { discard: 2, shanten: 0, ukeireTiles: [], ukeireCount: 6 }
      expect(lostVs(tied, best)).toBe(4)
    })
  })

  describe('gradeAction', () => {
    it('grades a discard that ties the best line as ok, with no missed call', () => {
      // 123456789m + 11223p (14 tiles): discarding one loose 2p reaches tenpai on the 1p/4p
      // ryanmen — the best line (ukeire 6), beating either pair-based shanpon this hand also has
      const hand = handFrom('123456789m11223p')
      const stats = statsFor(hand, 'discard', 10) // 2p
      const result = gradeAction(stats, 3, false)
      expect(result.grade).toBe('ok')
      expect(result.missed).toBeUndefined()
    })

    it('warns only for the dominated 1-shanten discard and gives a real draw as evidence', () => {
      const hand = handFrom('12378m1269p234s55z')
      const weak = statsFor(hand, 'discard', PIN + 5) // discard 6p, keeping 9p
      const counts = hand.counts.slice()
      const seen = weak.analysis.seen.slice()
      const result = gradeAction(weak, 1, false)
      expect(result.yours).toMatchObject({ shanten: 1, ukeireCount: 12 })
      expect(result.grade).toBe('warning')
      expect(result.missed).toBeUndefined()
      expect(result.shape).toEqual({
        discard: PIN + 8,
        draw: PIN + 3,
        yours: { shanten: 1, ukeireCount: 12 },
        better: { shanten: 1, ukeireCount: 16 },
      })
      expect(lostVs(result.yours, result.best)).toBe(0)
      const [row] = efficiencyLogRows(result, undefined, { id: PIN + 5, red: false })
      expect(row).toMatchObject({
        key: 'log.efficiency.discardShape',
        severity: 'warning',
        params: { tile: '6p', alternate: '9p', ukeire: 12 },
      })
      expect(row.detail).toContainEqual(
        expect.objectContaining({
          key: 'log.efficiency.shapeUkeire',
          params: expect.objectContaining({ draw: '4p', yoursUkeire: 12, betterUkeire: 16 }),
        }),
      )
      const good = gradeAction(statsFor(hand, 'discard', PIN + 8), 1, false)
      expect(good.grade).toBe('ok')
      expect(good.shape).toBeUndefined()
      expect(hand.counts).toEqual(counts)
      expect(weak.analysis.seen).toEqual(seen)
    })

    it('does not warn when the draws that distinguish two lines are exhausted', () => {
      const hand = handFrom('12378m1269p234s55z')
      const seen = hand.counts.slice()
      for (const tile of parseTenhou('4444p')) seen[tile.id]++
      const partial = gradeAction(statsFor(hand, 'discard', PIN + 5, false, seen), 1, false)
      expect(partial.shape?.draw).toBe(PIN + 6) // 4p is dead, so 56p does not gain; 67p still does
      for (const tile of parseTenhou('55557777p')) seen[tile.id]++
      const a = gradeAction(statsFor(hand, 'discard', PIN + 5, false, seen), 1, false)
      const b = gradeAction(statsFor(hand, 'discard', PIN + 8, false, seen), 1, false)
      expect(a.yours.ukeireCount).toBe(12)
      expect(b.yours.ukeireTiles).toEqual(a.yours.ukeireTiles)
      expect([a.grade, b.grade]).toEqual(['ok', 'ok'])
    })

    it('does not warn when each tied shape is better on a different neutral draw', () => {
      const hand = handFrom('12378m126p2346s55z')
      // 5p favors keeping 6p (56p), while 7s favors keeping 6s (67s).
      const a = gradeAction(statsFor(hand, 'discard', PIN + 5), 1, false)
      const b = gradeAction(statsFor(hand, 'discard', SOU + 5), 1, false)
      expect(a.yours).toMatchObject({ shanten: 1, ukeireCount: 12 })
      expect(b.yours.ukeireTiles).toEqual(a.yours.ukeireTiles)
      expect([a.grade, b.grade]).toEqual(['ok', 'ok'])
    })

    it('prefers more unseen copies only in an equal-gain, one-draw-each trade-off', () => {
      const hand = handFrom('12345689m8p8s1155z')
      // 7z is the initial indicator. The three 7p could be an opponent's exposed pon.
      const seen = hand.counts.slice()
      seen[HONOR + 6]++
      const grade = (tile: number) =>
        gradeAction(statsFor(hand, 'discard', tile, false, seen), 1, false)
      const eightPin = PIN + 7
      const eightSou = SOU + 7
      expect(grade(eightPin).yours).toMatchObject({ shanten: 1, ukeireCount: 8 })
      expect(grade(eightPin).yours.ukeireTiles).toEqual(grade(eightSou).yours.ukeireTiles)
      expect([grade(eightPin).grade, grade(eightSou).grade]).toEqual(['ok', 'ok'])

      seen[PIN + 6] += 3
      expect(grade(eightPin).grade).toBe('ok')
      const warned = grade(eightSou)
      expect(warned.grade).toBe('warning')
      expect(warned.missed).toBeUndefined()
      expect(warned.shape).toEqual({
        discard: eightPin,
        draw: SOU + 6,
        yours: { shanten: 1, ukeireCount: 8 },
        better: { shanten: 1, ukeireCount: 12 },
        tradeoff: { betterCopies: 4, yoursDraw: PIN + 6, yoursCopies: 1 },
      })
      expect(lostVs(warned.yours, warned.best)).toBe(0)
      const [row] = efficiencyLogRows(warned, undefined, { id: eightSou, red: false })
      expect(row).toMatchObject({
        key: 'log.efficiency.discardShapePreference',
        severity: 'warning',
      })
      expect(row.detail).toContainEqual({
        key: 'log.efficiency.shapeVisibility',
        params: {
          alternate: '8p',
          draw: '7s',
          betterCopies: 4,
          otherDraw: '7p',
          yoursCopies: 1,
          gain: 4,
        },
      })

      seen[PIN + 6]++
      // Once all four 7p are accounted for, the same choice strictly dominates.
      const strict = grade(eightSou)
      expect(strict.grade).toBe('warning')
      expect(strict.shape).toMatchObject({ discard: eightPin, draw: SOU + 6 })
      expect(strict.shape?.tradeoff).toBeUndefined()
    })

    it('does not use copy counts to rank unequal gains on a two-draw trade-off', () => {
      const hand = handFrom('12345689m8p8s1155z')
      const seen = hand.counts.slice()
      // 7p would still favor 8s as a cut, but its resulting ukeire drops to 10. The 7s side is
      // still worth 12, so the two-draw trade-off is no longer symmetric.
      for (const tile of parseTenhou('66777p7z')) seen[tile.id]++
      for (const tile of [PIN + 7, SOU + 7]) {
        const result = gradeAction(statsFor(hand, 'discard', tile, false, seen), 1, false)
        expect(result.yours).toMatchObject({ shanten: 1, ukeireCount: 8 })
        expect(result.grade).toBe('ok')
      }
    })

    it('does not compare equal ukeire counts from different immediate draws', () => {
      const hand = handFrom('99m358899p799s116z')
      const stats = statsFor(hand, 'discard', PIN + 4) // 5p instead of 3p
      expect(stats.yours.shanten).toBe(1)
      expect(stats.yours.ukeireCount).toBe(stats.best.ukeireCount)
      expect(stats.yours.ukeireTiles).not.toEqual(stats.best.ukeireTiles)
      expect(gradeAction(stats, 1, false).grade).toBe('ok')
    })

    it('keeps the missed-kita warning ahead of a shape warning at 1-shanten', () => {
      const hand = handFrom('126p23478s111455z')
      const result = gradeAction(statsFor(hand, 'discard', PIN + 5, true), 1, true)
      expect(result.yours.shanten).toBe(1)
      expect(result.grade).toBe('warning')
      expect(result.missed).toEqual({ kind: 'kita', tile: NORTH })
      expect(result.shape).toBeUndefined()
    })

    it('skips the shape grading in EV mode', () => {
      const hand = handFrom('12378m1269p234s55z')
      const result = gradeAction(statsFor(hand, 'discard', PIN + 5), 1, false, 'ev')
      expect(result.grade).toBe('ok')
      expect(result.shape).toBeUndefined()
    })

    it('grades a discard that loses shanten/ukeire as error', () => {
      const hand = handFrom('123456789m11223p')
      const stats = statsFor(hand, 'discard', 9) // 1p: also tenpai, but the worse shanpon wait
      const result = gradeAction(stats, 3, false)
      expect(result.grade).toBe('error')
    })

    it('flags a same-value kita as a missed call, graded warning not error (sanma)', () => {
      // 123456789p123s1z4z (14 tiles): the loose North (4z) is the only tenpai-reaching discard,
      // so discarding it plainly ties the best line while pulling it (kita) ties it too
      const hand = handFrom('123456789p123s1z4z')
      const stats = statsFor(hand, 'discard', NORTH, true)
      const result = gradeAction(stats, 5, true)
      expect(result.grade).toBe('warning')
      expect(result.missed).toEqual({ kind: 'kita', tile: NORTH })
    })

    it('flags a same-value closed kan as a missed call, graded warning not error', () => {
      // 123456m78s22p333z + the fourth 3z (14 tiles): discarding a spare 3z reaches tenpai
      // (6s/9s), tying the line kanning the quad would also reach
      const hand = handFrom('123456m78s22p3333z')
      const stats = statsFor(hand, 'discard', HONOR + 2) // 3z
      const result = gradeAction(stats, 4, false)
      expect(result.grade).toBe('warning')
      expect(result.missed).toEqual({ kind: 'kan', tile: HONOR + 2 })
    })

    it('never grades a kita pull warning — only ok or error', () => {
      const hand = handFrom('123456789p123s1z4z')
      const good = statsFor(hand, 'kita', NORTH, true)
      expect(gradeAction(good, 5, true).grade).toBe('ok')

      // pulling a North that is load-bearing (the hand's head) costs shanten
      const pairHand = handFrom('123456789p239s44z')
      const bad = statsFor(pairHand, 'kita', NORTH, true)
      const badResult = gradeAction(bad, 5, true)
      expect(badResult.grade).toBe('error')
      expect(badResult.missed).toBeUndefined()
    })

    it('never grades a kan call warning — only ok or error', () => {
      const hand = handFrom('123456m78s22p3333z')
      const good = statsFor(hand, 'kan', HONOR + 2)
      const goodResult = gradeAction(good, 4, false)
      expect(goodResult.grade).toBe('ok')
      expect(goodResult.missed).toBeUndefined()

      // 788889s decomposes losslessly as 789s + 888s; kanning the four 8s strands the 7s/9s
      const badHand = handFrom('123456m78889s19p8s')
      const bad = statsFor(badHand, 'kan', 25) // 8s
      const badResult = gradeAction(bad, 1, false)
      expect(badResult.grade).toBe('error')
      expect(badResult.missed).toBeUndefined()
    })
  })

  describe('handFromSnapshot', () => {
    it('rebuilds an equivalent Hand from a snapshot hand, its drawn tile and meld count', () => {
      const tiles = parseTenhou('123456789m1122p')
      const hand = handFromSnapshot(tiles, parseTenhou('3p')[0], 1)
      expect(hand.counts[11]).toBe(1) // 3p
      expect(hand.melds).toBe(1)
    })
  })

  describe('discardDetail', () => {
    it('carries the ukeire total on the label, so the list has a size before it is counted', () => {
      const hand = handFrom('123456789m11223p')
      const stats = statsFor(hand, 'discard', 10)
      const result = gradeAction(stats, 3, false)
      const [yours] = discardDetail(result)

      expect(yours.key).toBe('log.efficiency.yourDiscardTotal')
      expect(yours.params).toEqual({ count: result.yours.ukeireCount })
      // the count is copies left in the wall, not kinds — the legend below the block says so
      expect(result.yours.ukeireCount).toBeGreaterThan(result.yours.ukeireTiles.length)
    })

    it('adds the best line with its own total once the choice was an actual mistake', () => {
      const hand = handFrom('123456789m11223p')
      // 9m breaks a finished run: a real shanten regression, not a tie
      const result = gradeAction(statsFor(hand, 'discard', 8), 3, false)
      expect(result.grade).toBe('error')

      const detail = discardDetail(result)
      const best = detail.find((line) => line.key === 'log.efficiency.bestDiscardTotal')!
      expect(best.params).toEqual({ count: result.best.ukeireCount })
      expect(best.tiles).toEqual([{ id: result.best.discard, red: false }])
    })

    it('closes the block with one legend, whether or not the best line is there', () => {
      const hand = handFrom('123456789m11223p')
      const tie = discardDetail(gradeAction(statsFor(hand, 'discard', 10), 3, false))
      const mistake = discardDetail(gradeAction(statsFor(hand, 'discard', 8), 3, false))

      for (const detail of [tie, mistake]) {
        expect(detail.filter((line) => line.key === 'log.detail.ukeireLegend')).toHaveLength(1)
        expect(detail.at(-1)!.key).toBe('log.detail.ukeireLegend')
      }
    })
  })

  describe('efficiencyLogRows', () => {
    it('emits a discardBest row with the drawn tile when best, no drawn-tile variant otherwise', () => {
      const hand = handFrom('123456789m11223p')
      const stats = statsFor(hand, 'discard', 10)
      const result = gradeAction(stats, 3, false)
      const tile = { id: 10, red: false }

      const withDraw = efficiencyLogRows(result, { id: 10, red: false }, tile)
      expect(withDraw[0].key).toBe('log.efficiency.discardBestDrew')

      const withoutDraw = efficiencyLogRows(result, undefined, tile)
      expect(withoutDraw[0].key).toBe('log.efficiency.discardBest')
    })

    it('emits a tenpai row once the graded discard reaches tenpai', () => {
      const hand = handFrom('123456789m11223p')
      const stats = statsFor(hand, 'discard', 10)
      const result = gradeAction(stats, 3, false)
      const rows = efficiencyLogRows(result, undefined, { id: 10, red: false })
      expect(rows.some((row) => row.key === 'log.efficiency.tenpai')).toBe(true)
    })

    it('emits a missedKan row for a warning-graded discard', () => {
      const hand = handFrom('123456m78s22p3333z')
      const stats = statsFor(hand, 'discard', HONOR + 2)
      const result = gradeAction(stats, 4, false)
      const rows = efficiencyLogRows(result, undefined, { id: HONOR + 2, red: false })
      expect(rows.some((row) => row.key === 'log.efficiency.missedKan')).toBe(true)
    })

    it('leaves the tiles its own sentence names to the sentence', () => {
      // the row's prose carries tenhou codes that `splitTileCodes` draws where they stand, so a
      // strip above the row would be the same tiles a second time, one line apart
      const hand = handFrom('123456789m11223p')
      const mistake = gradeAction(statsFor(hand, 'discard', 8), 3, false)
      const rows = efficiencyLogRows(mistake, { id: 10, red: false }, { id: 8, red: false })

      for (const row of rows.filter((r) => r.key !== 'log.efficiency.tenpai')) {
        expect(row.tiles, row.key).toBeUndefined()
      }
      // the waits are the exception the rule is for: nothing in "waiting on" names them
      const tenpai = rows.find((r) => r.key === 'log.efficiency.tenpai')
      if (tenpai) expect(tenpai.tiles?.length).toBeGreaterThan(0)
    })

    it('keeps the kan pair, whose replacement draw the sentence cannot name', () => {
      const hand = handFrom('123456m78s22p3333z')
      const result = gradeAction(statsFor(hand, 'kan', HONOR + 2), 4, false)
      const rows = efficiencyLogRows(result, { id: 10, red: false }, { id: HONOR + 2, red: false })
      expect(rows[0].tiles).toEqual([
        { id: HONOR + 2, red: false },
        { id: 10, red: false },
      ])
    })
  })

  describe('applyEvGrade', () => {
    const bands = PUSH_EV_BANDS.statistical

    function evRanking(tiles: number[], evs: number[]): DiscardEv[] {
      return tiles
        .map((tile, i) => ({ tile, ev: evs[i]!, dealIn: 0, terms: [] }))
        .sort((a, b) => b.ev - a.ev)
    }

    it('overrides an ukeire-ok grade to error when EV disagrees', () => {
      // ukeire ties two discards; EV says one keeps a much better shape
      const hand = handFrom('123456789m11223p')
      const base = gradeAction(statsFor(hand, 'discard', 10), 3, false) // 2p, tied for best
      expect(base.grade).toBe('ok')

      const ranking = evRanking([8, 10], [0, -1200])
      const graded = applyEvGrade(base, ranking, 'statistical', bands)
      expect(graded.grade).toBe('error')
      expect(graded.ev?.delta).toBe(1200)
      // the ukeire numbers stay exactly what the base pass computed — EV overrides the verdict,
      // never the evidence
      expect(graded.yours).toBe(base.yours)
      expect(graded.best).toBe(base.best)
    })

    it('stays ok when the EV ranking agrees within ε₁, even off a ukeire mistake', () => {
      const hand = handFrom('123456789m11223p')
      const mistake = gradeAction(statsFor(hand, 'discard', 8), 3, false)
      expect(mistake.grade).toBe('error')

      const ranking = evRanking([10, 8], [0, -bands.near])
      const graded = applyEvGrade(mistake, ranking, 'statistical', bands)
      expect(graded.grade).toBe('ok')
    })

    it('never turns "warning" (a missed free kan) into a third EV bucket', () => {
      const hand = handFrom('123456m78s22p3333z')
      const warned = gradeAction(statsFor(hand, 'discard', HONOR + 2), 4, false)
      expect(warned.grade).toBe('warning')

      const ranking = evRanking([HONOR + 2], [0])
      const graded = applyEvGrade(warned, ranking, 'statistical', bands)
      expect(graded.grade).toBe('ok')
      expect(graded.missed).toEqual(warned.missed)
    })

    it('prepends the EV band and legend ahead of the ukeire lines', () => {
      const hand = handFrom('123456789m11223p')
      const base = gradeAction(statsFor(hand, 'discard', 10), 3, false)
      const ranking = evRanking([10, 8], [0, -900])
      const graded = applyEvGrade(base, ranking, 'houou', PUSH_EV_BANDS.houou)
      const detail = discardDetail(graded)
      expect(detail[0].key).toBe('log.evBand')
      expect(detail[0].bars).toHaveLength(2)
      expect(detail[1].key).toBe('log.detail.evLegend')
      expect(detail.some((line) => line.key === 'log.efficiency.yourDiscardTotal')).toBe(true)
    })

    it('bands the compact verdict on ev.quality rather than the shanten check', () => {
      const hand = handFrom('123456789m11223p')
      const base = gradeAction(statsFor(hand, 'discard', 10), 3, false) // tied shanten either way
      const nearMiss = applyEvGrade(
        base,
        evRanking([8, 10], [0, -bands.near - 1]),
        'statistical',
        bands,
      )
      const badMiss = applyEvGrade(
        base,
        evRanking([8, 10], [0, -bands.wrong]),
        'statistical',
        bands,
      )
      expect(efficiencyVerdictSeverity(nearMiss)).toBe('warning')
      expect(efficiencyVerdictSeverity(badMiss)).toBe('error')
    })
  })
})
