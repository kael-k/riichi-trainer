import { describe, expect, it } from 'vitest'
import { createMatch } from '../../core/match'
import { beginTurn, createRound, finishTurn, stepRound, type RoundOptions } from '../../core/round'
import { doraIndex, importTenhou } from '../../core/tenhouImport'
import { dealtIndices } from '../../core/wall'
import convlog from '../../core/testdata/convlog.json'
import { tileCode } from '../../core/tiles'
import { replayTo } from '../../core/table'
import { actionRow, replayRows, rowsBefore, type MatchRow } from './matchRows'

const OPTIONS: RoundOptions = {
  sanma: false,
  aka: true,
  kiriageMangan: false,
  match: createMatch(false),
  calls: true,
  riichi: true,
  wins: true,
  calledKan: true,
}

/** Plays seeded rounds and builds every row the way `useMatchRound` does — at report time, inside
 *  the step loop, once the turn has been applied. */
function rowsOf(seed: string): MatchRow[] {
  const state = createRound([], 4, OPTIONS, seed)
  const rows: MatchRow[] = []
  for (const event of stepRound(state, OPTIONS)) {
    const row = actionRow(event, { round: state, options: OPTIONS })
    if (row) rows.push(row)
  }
  return rows
}

describe('actionRow', () => {
  it("names a riichi seat's later throws as forced, and the declaration as a free discard", () => {
    // the first seed whose round has a seat declare and then keep discarding
    const rows = Array.from({ length: 40 }, (_, i) => rowsOf(`rows-${i}`)).find((r) =>
      r.some((row) => row.key === 'log.match.discardForced'),
    )!
    expect(rows).toBeDefined()
    const declarer = rows.find((r) => r.key === 'log.match.riichi')!.seat
    const own = rows.filter((r) => r.seat === declarer && r.key.startsWith('log.match.discard'))
    const declared = rows.findIndex((r) => r.key === 'log.match.riichi')
    // the declaration tile is the row straight after the riichi row, and it is a free choice
    expect(rows[declared + 1]).toMatchObject({ key: 'log.match.discard', seat: declarer })
    // every throw of that seat after it is forced, and only a declared seat's ever is
    const after = own.slice(own.indexOf(rows[declared + 1]) + 1)
    expect(after.length).toBeGreaterThan(0)
    expect(after.every((r) => r.key === 'log.match.discardForced')).toBe(true)
    const declarers = new Set(rows.filter((r) => r.key === 'log.match.riichi').map((r) => r.seat))
    expect(rows.every((r) => r.key !== 'log.match.discardForced' || declarers.has(r.seat))).toBe(
      true,
    )
  })
})

describe('actionRow stats jobs', () => {
  it('captures a live Houou objective at decision time, but not for imported or other seats', () => {
    const options: RoundOptions = {
      ...OPTIONS,
      algorithms: ['ev'],
      ev: [{ model: 'houou', objective: 'points' }],
    }
    const round = createRound([], 4, options, 'houou-audit-h1-27-1-0')
    beginTurn(round, options)
    const event = finishTurn(round, options).find((e) => e.kind === 'discard')
    if (!event) throw new Error('expected a discard')
    const live = actionRow(event, { round, options })?.stats
    expect(live?.hououObjective).toBe('points')
    expect(live?.importedReplay).toBeUndefined()
    round.players[event.seat].algorithm = 'manual'
    expect(actionRow(event, { round, options })?.stats?.hououObjective).toBeUndefined()
  })

  it("point at the row's own entry: a discard's tile, a call's caller, nothing past it", () => {
    const rows = Array.from({ length: 10 }, (_, i) => rowsOf(`jobs-${i}`)).flat()
    const calls = rows.filter((r) => r.key === 'log.match.call')
    expect(calls.length).toBeGreaterThan(0)
    for (const row of rows) {
      const job = row.stats
      if (row.key === 'log.match.discardForced' || !row.key.match(/discard$|call$/)) {
        expect(job).toBeUndefined()
        continue
      }
      expect(job).toBeDefined()
      const entry = job!.round.log[job!.at]
      // the slice ends on the action itself, so the job can never price what came after it
      expect(job!.round.log).toHaveLength(job!.at + 1)
      expect(job!.round.match).toBe(OPTIONS.match)
      expect(entry.seat).toBe(row.seat)
      if (row.key === 'log.match.call') expect(entry.kind).toBe('call')
      else if (entry.kind === 'discard') {
        expect(tileCode(entry.tile.id, entry.tile.red)).toBe(row.params?.tile)
      } else throw new Error(`expected a discard, got ${entry.kind}`)
    }
  })
})

describe('replayRows', () => {
  const imported = importTenhou(convlog)
  if (!('game' in imported)) throw new Error('the fixture imports')
  const { game } = imported
  const rules = { sanma: false, aka: game.rules.aka, kiriageMangan: false }
  const rows = replayRows(game, rules)

  it('tags every action with its seat and its own log index, and prices the free ones', () => {
    const actions = rows.filter((r) => r.seat !== undefined)
    expect(actions.length).toBeGreaterThan(100)
    for (const row of actions) {
      const log = game.rounds[row.round].log
      expect(log[row.at].seat).toBe(row.seat)
      if (row.stats) expect(row.stats).toMatchObject({ at: row.at, importedReplay: true })
    }
    const free = actions.filter((r) => r.key === 'log.match.discard')
    expect(free.length).toBeGreaterThan(0)
    expect(free.every((r) => r.stats !== undefined && r.stats.hououObjective === undefined)).toBe(
      true,
    )
    expect(rows.some((r) => r.key === 'log.match.call' && r.params?.kind === 'minkan')).toBe(true)
    expect(rows.some((r) => r.key === 'log.match.riichi')).toBe(true)
    // ids are stable and unique: the log keys its rows on them
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
  })

  it('shows every recorded public declaration exactly once, with caller, source and physical meld', () => {
    let calls = 0
    for (const [round, record] of game.rounds.entries()) {
      for (const [at, entry] of record.log.entries()) {
        if (entry.kind === 'call') {
          calls++
          const announcements = rows.filter(
            (r) => r.round === round && r.at === at && r.key === 'log.match.call',
          )
          expect(announcements).toHaveLength(1)
          const row = announcements[0]
          expect(row).toMatchObject({
            seat: entry.seat,
            tableAnnouncement: true,
            params: { kind: entry.call.kind },
          })
          const previous = record.log.slice(0, at).findLast((e) => e.kind === 'discard')!
          expect(row.params?.called).toBe(tileCode(previous.tile.id, previous.tile.red))
          expect(String(row.params?.tiles).split(' ')).toHaveLength(entry.call.from.length)
        }
        if (entry.kind === 'kita' || entry.kind === 'ankan' || entry.kind === 'kakan')
          expect(
            rows.filter((r) => r.round === round && r.at === at && r.tableAnnouncement),
          ).toHaveLength(1)
      }
    }
    expect(calls).toBeGreaterThan(10)
    expect(rows.filter((r) => r.key === 'log.match.call')).toHaveLength(calls)
  })

  it('captures own recorded tiles and public context before the chosen discard, never future draws or concealed opponents', () => {
    const free = rows.filter((row) => row.comparison)
    expect(free.length).toBeGreaterThan(100)
    // Sample early and late across all rounds against independent positions rebuilt from the record.
    for (const row of free.filter((_, i) => i % 17 === 0)) {
      const comparison = row.comparison!
      const recorded = game.rounds[row.round]
      const core = replayTo(recorded, rules, row.at)
      const view = comparison.snapshot.view
      expect(view.seat).toBe(row.seat)
      expect(view.concealed).toEqual(core.round.players[view.seat].concealed)
      expect(view.discardHistory).toEqual(core.round.discards)
      expect(view.wallLeft).toBe(core.round.liveWall.length)
      expect(view.concealed).toContainEqual(comparison.tile)
      expect(view.forbiddenDiscards ?? []).not.toContain(comparison.tile.id)
      expect(view).not.toHaveProperty('wall')
      expect(view.players.every((player) => !('concealed' in player) && !('hand' in player))).toBe(
        true,
      )
      expect(rowsBefore(rows, { round: row.round, step: row.at })).not.toContain(row)
      expect(rowsBefore(rows, { round: row.round, step: row.at + 1 })).toContain(row)
    }
    expect(
      rows.filter((row) => row.key === 'log.match.discardForced').every((row) => !row.comparison),
    ).toBe(true)
  })

  it('does not analyze invented filler for an unknown own tile or public indicator', () => {
    const recorded = game.rounds[0]
    const first = rows.find((row) => row.round === 0 && row.comparison)!
    expect(first.comparison).toBeDefined()
    const indices = [dealtIndices(first.seat!, 4)[0], doraIndex(false, 0)]
    for (const index of indices) {
      const revealed = [...recorded.revealed]
      revealed[index] = false
      const incomplete = replayRows({ ...game, rounds: [{ ...recorded, revealed }] }, rules)
      expect(
        incomplete.find((row) => row.at === first.at && row.seat === first.seat)?.comparison,
      ).toBeUndefined()
    }
  })

  it('ends every round with the engine’s own result, and seat-less boundary rows', () => {
    game.rounds.forEach((round, i) => {
      const own = rows.filter((r) => r.round === i)
      expect(own[0]).toMatchObject({ key: 'log.dealt', at: -1 })
      expect(own.at(-1)).toMatchObject({ key: 'log.match.result', at: round.log.length - 1 })
      expect(own[0].seat).toBeUndefined()
      expect(own.at(-1)!.seat).toBeUndefined()
    })
    // the fixture imports clean, so no notice rows
    expect(rows.some((r) => r.key.startsWith('log.match.notice'))).toBe(false)
  })

  it("closes a round with the import's notice, a settlement disagreement naming both sides", () => {
    const record = [8000, -8000, 0, 0]
    const engine = game.rounds[0].deltas
    const noted = replayRows(
      {
        ...game,
        rounds: [{ ...game.rounds[0], notice: { code: 'pays', record, engine } }],
      },
      rules,
    )
    const notice = noted.at(-1)!
    expect(notice).toMatchObject({ key: 'log.match.notice.pays', round: 0 })
    expect(notice.at).toBe(game.rounds[0].log.length - 1)
    expect(notice.seat).toBeUndefined()
    expect(notice.detail).toHaveLength(4)
    expect(notice.detail![0].params!.amount).toBe(
      `+8,000 → ${engine[0] >= 0 ? '+' : ''}${engine[0].toLocaleString()}`,
    )
  })

  it('shows only the deal at step 0, and the result only once the round is over', () => {
    const start = rowsBefore(rows, { round: 0, step: 0 })
    expect(start.map((r) => r.key)).toEqual(['log.dealt'])
    const length = game.rounds[0].log.length
    const before = rowsBefore(rows, { round: 0, step: length - 1 })
    expect(before.some((r) => r.key === 'log.match.result')).toBe(false)
    const end = rowsBefore(rows, { round: 0, step: length })
    expect(end.at(-1)!.key).toBe('log.match.result')
    // the next round's step 0 adds exactly its deal
    expect(rowsBefore(rows, { round: 1, step: 0 })).toEqual([
      ...end,
      rows.find((r) => r.round === 1)!,
    ])
  })
})
