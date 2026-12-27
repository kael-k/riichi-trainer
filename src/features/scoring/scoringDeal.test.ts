import { describe, expect, it, vi } from 'vitest'
import { completeWall } from '../../core/wall'
import { findScoringDeal, replayScoringWall } from './scoringDeal'

const OPTIONS = {
  sanma: false,
  aka: true,
  kiriageMangan: false,
  testHan: true,
  testFu: true,
  testPoints: true,
  ignoreFuOnLimit: true,
}
const wall = (id: number, sanma = false) => completeWall([], sanma, true, `scoring-test-${id}`)

// Only the source of walls and the lesson coin are controlled. These are entire native games,
// not fabricated yaku rows. Throw if the selector asks for even one more wall than permitted.
async function run(ids: number[], coin: number, options = OPTIONS) {
  let i = 0
  const walls = ids.map((id) => wall(id, options.sanma))
  const yieldTurn = vi.fn(async () => {})
  const result = await findScoringDeal(options, {
    roll: () => coin,
    dealWall: () => {
      if (i >= walls.length) throw new Error('searched past the fixture')
      return walls[i++]
    },
    yieldTurn,
  })
  return { result, count: i, yields: yieldTurn.mock.calls.length }
}

describe('fresh scoring deals', () => {
  it('still takes the first natural win, even with a richer win next', async () => {
    const x = await run([7, 1, 12], 0.1)
    expect([x.count, x.yields]).toEqual([2, 1])
    expect(x.result?.win.score.yaku.map((y) => y.name)).toEqual(['riichi'])
  })
  it('finds real mixed triple sequences, keeping common-but-useful shapes in reserve', async () => {
    const x = await run([1, 5, 4, 12], 0.8)
    expect(x.count).toBe(4)
    expect(x.result?.win.score.yaku.map((y) => y.name)).toContain('sanshokuDoujun')
    expect(x.result?.wall).toEqual(wall(12))
    expect(x.result?.win).toEqual(replayScoringWall(x.result!.wall, OPTIONS)?.win)
  })
  it('counts draws in its extra budget, keeps the best actual win, and breaks ties in deal order', async () => {
    const x = await run([1, 5, 4, 7, 7, 7, 12], 0.8)
    expect([x.count, x.yields]).toEqual([6, 5])
    expect(x.result?.wall).toEqual(wall(5))
    expect(x.result?.win.score.fu).toBe(25)
  })
  it('targets fu for fu-only drills, not simply the largest han', async () => {
    const x = await run([1, 15], 0.85, { ...OPTIONS, testHan: false, testPoints: false })
    expect(x.count).toBe(2)
    expect(x.result?.win.score.fu).toBeGreaterThanOrEqual(50)
    expect(x.result?.win.score.han).toBeLessThan(5)
  })
  it('does not promote a later yakuman or discard the first natural yakuman', async () => {
    const rules = { ...OPTIONS, sanma: true }
    const first = await run([2, 29], 0.9, rules)
    expect(first.count).toBe(1)
    expect(first.result?.win.score.yakuman.length).toBeGreaterThan(0)
    const later = await run([21, 2, 29], 0.9, rules)
    expect(later.count).toBe(3)
    expect(later.result?.win.score.yaku.map((x) => x.name)).toContain('honitsu')
  })
  it('never goes past the original 40-wall budget, even for a last-try ordinary win', async () => {
    const x = await run([...Array<number>(39).fill(7), 1], 0.9)
    expect(x.count).toBe(40)
    expect(x.result?.wall).toEqual(wall(1))
  })
  it('stops obsolete searches between walls', async () => {
    const abort = new AbortController()
    const dealWall = vi.fn(() => wall(1))
    const result = await findScoringDeal(OPTIONS, {
      roll: () => 0.8,
      dealWall,
      signal: abort.signal,
      yieldTurn: async () => {
        abort.abort()
      },
    })
    expect(result).toBeNull()
    expect(dealWall).toHaveBeenCalledTimes(1)
  })
})
