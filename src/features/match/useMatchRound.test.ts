import { StrictMode } from 'react'
import thirdRow from '../../core/testdata/native-third-row.json'
import { actionStats } from '../../core/table'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HONOR, PIN, parseTenhou } from '../../core/tiles'
import { dealtIndices, wallWithHands, wallWithHand } from '../../core/wall'
import { useLog } from '../../store/log'
import {
  encodeSituation,
  decodeSituation,
  emptySituation,
  type Situation,
} from '../situation/urlCodec'
import { linkedSeats, useMatchRound, type MatchOptions } from './useMatchRound'

// no `?wall=` link behind these tests — every round comes from ordinary local play, never a
// resync (`useMatchRound`'s own `situation.wall.length > 0` guard)
const NO_LINK = emptySituation()

const BARE: MatchOptions = {
  format: 'hanchan',
  sanma: false,
  aka: false,
  kiriageMangan: false,
  seats: null,
  showOpponentHands: false,
  // unpaced, so the whole board settles inside a synchronous `act()`
  pace: 0,
  showSeatWaits: false,
  // `/match` deals unseeded, which is right for a real match and impossible to test against: the
  // loop below has a fixed iteration cap and a bail-out, so a fresh wall per run made this file
  // fail roughly one full-suite run in two and pass in isolation
  seed: 'match-test',
}

/** Plays the manual seat (seat 0, `resolveSeatConfig`'s default) tsumogiri, declining every claim
 *  offered along the way — real mahjong runs `wins`/`riichi`/`claims` all on, so a round can end
 *  on a bot's ron/tsumo, an exhaustive draw, or (rarely) the seat's own tsumo just as well as a
 *  full go-round. The cap is generous: a hand is ~18 turns, this is every seat's. */
function playToSettlement(result: { current: ReturnType<typeof useMatchRound> }) {
  for (let i = 0; i < 200; i++) {
    if (result.current.settlement) return
    if (result.current.claim) act(() => result.current.answer({ kind: 'pass' }))
    else if (result.current.acting === result.current.seatIndex && !result.current.finished) {
      act(() => result.current.discard(result.current.hand.length))
    } else {
      // `useRound` is unpaced here, so every AI turn has already run to completion inside the
      // `act()` that released it: reaching this with no settlement means the board is stuck, not
      // busy. Say so here rather than falling out of the loop and failing on `settlement` being
      // null two lines later, which reads as "the round did not finish" and is not the same bug.
      throw new Error(
        `stuck after ${i} steps: acting=${result.current.acting} seat=${result.current.seatIndex} ` +
          `finished=${result.current.finished} claim=${result.current.claim !== undefined}`,
      )
    }
  }
  throw new Error('did not settle in 200 steps')
}

describe('linkedSeats', () => {
  // a shared `/match` link opens straight onto the board (`MatchPage`), so the cast has to come
  // from the link rather than from the setup screen's own shuffle — which would otherwise move the
  // reader to a different seat than the one the link was shared from
  it("plays the link's own seat and leaves the rest to the bots", () => {
    expect(linkedSeats({ ...emptySituation(), seat: 'W' })).toEqual({
      modes: ['balanced', 'balanced', 'manual', 'balanced'],
    })
    expect(linkedSeats({ ...emptySituation(), seat: 'S', sanma: true })).toEqual({
      modes: ['balanced', 'manual', 'balanced'],
    })
    // an absent or unparseable `?seat=` decodes to 'E', which is seat 0 either way
    expect(linkedSeats(emptySituation()).modes[0]).toBe('manual')
  })

  it('pins bot policies and explicit Heuristic objectives in a shared continuation', () => {
    const data = {
      ...emptySituation(),
      seat: 'S' as const,
      algorithms: ['play-for-first', 'manual', 'avoid-last', 'ev'] as const,
    }
    const params = new URLSearchParams(
      encodeSituation({
        ...data,
        algorithms: [...data.algorithms],
        evObjectives: ['points', 'placement', 'placement', 'points'],
      }),
    )
    const config = linkedSeats(decodeSituation(params))
    expect(config.modes).toEqual([...data.algorithms])
    expect(config.ev?.[3]?.objective).toBe('points')
  })
})

describe('useMatchRound', () => {
  it('restores the native South log at its original decision boundaries without duplicating a rewind', () => {
    useLog.getState().clear()
    const situation = decodeSituation(new URLSearchParams(thirdRow))
    const options = { ...BARE, aka: true, seats: linkedSeats(situation) }
    const hook = renderHook((link: Situation) => useMatchRound(options, link), {
      initialProps: situation,
      wrapper: StrictMode,
    })
    const rows = useLog.getState().entries
    expect(rows.filter((r) => r.key === 'log.dealt')).toHaveLength(1)
    expect(rows.filter((r) => r.key === 'log.match.discard')).toHaveLength(51)
    expect(rows.filter((r) => r.key === 'log.match.call').map((r) => [r.params, r.stats])).toEqual([
      [{ wind: 'N', from: 'E', kind: 'pon', called: '2s', tiles: '2s 2s' }, undefined],
      [{ wind: 'E', from: 'N', kind: 'chi', called: '7p', tiles: '8p 9p' }, undefined],
    ])
    const passes = rows.filter((r) => r.key === 'log.match.pass')
    expect(passes.map((r) => [r.params?.from, r.params?.tile, r.params?.offers])).toEqual([
      ['E', '5p', ['pon']],
      ['W', '0p', ['pon']],
      ['N', '5m', ['pon']],
    ])
    for (const r of passes) {
      expect(r.tableAnnouncement).toBeUndefined()
      const link = decodeSituation(new URLSearchParams(r.situation))
      expect(link.log.length).toBe(r.stats!.at)
      const stats = actionStats(r.stats!)
      expect(stats).toMatchObject({
        kind: 'call',
        alternatives: [
          {
            call: { kind: 'pon' },
            ev: null,
            shape: { pass: { shanten: 1 }, bestAfter: { shanten: 2 } },
          },
        ],
      })
    }
    const reviewed = rows.filter((r) => r.comparison)
    expect(reviewed.length).toBeGreaterThan(5)
    for (const r of reviewed) {
      expect(r.seat).toBe(1)
      expect(r.stats!.at).toBe(decodeSituation(new URLSearchParams(r.situation)).log.length)
      const before = situation.log.slice(0, r.stats!.at)
      expect(r.comparison!.snapshot.view.discardHistory).toHaveLength(
        before.filter((e) => e.kind === 'discard').length,
      )
    }
    expect(rows.filter((r) => r.seat !== 1).every((r) => !r.stats && !r.comparison)).toBe(true)
    const before = useLog.getState().undoTargets.length
    hook.rerender(decodeSituation(new URLSearchParams(passes.at(-1)!.situation)))
    expect(hook.result.current.claim).toMatchObject({ kind: 'discard', seat: 1 })
    expect(useLog.getState().entries).toHaveLength(rows.length)
    expect(useLog.getState().undoTargets).toHaveLength(before)
  })
  it.each([false, true])(
    'releases only the completed manual discard comparison (sanma=%s)',
    (sanma) => {
      useLog.setState({ entries: [] })
      const { result } = renderHook(() =>
        useMatchRound(
          {
            ...BARE,
            sanma,
            seats: {
              modes: sanma
                ? ['manual', 'efficiency', 'efficiency']
                : ['manual', 'efficiency', 'efficiency', 'efficiency'],
            },
          },
          NO_LINK,
        ),
      )
      // No comparison for a live question: the snapshot is released with its answered row.
      expect(useLog.getState().entries.every((entry) => !entry.comparison)).toBe(true)
      const held = [...result.current.hand, result.current.drawn!]
      const tile = result.current.drawn!
      act(() => result.current.discard(result.current.hand.length))
      const rows = useLog.getState().entries
      const mine = rows.find((entry) => entry.comparison)!
      expect(mine.comparison?.tile).toEqual(tile)
      expect(mine.comparison?.snapshot.view.concealed).toHaveLength(held.length)
      expect(mine.comparison?.snapshot.view.concealed).toEqual(expect.arrayContaining(held))
      expect(mine.comparison?.snapshot.view.river).toEqual([])
      expect(rows.filter((entry) => entry.seat !== 0).every((entry) => !entry.comparison)).toBe(
        true,
      )
    },
  )

  it.each([false, true])(
    'restores a recorded manual pon pass without leaking opponent hands (sanma=%s)',
    (sanma) => {
      useLog.getState().clear()
      const wall = wallWithHands(
        ['119m2468p24689s1z', '19m135679p99s237z'].map(parseTenhou),
        sanma,
        false,
        'native-pass',
      )
      const nine = parseTenhou('9s')[0]
      const link = {
        ...NO_LINK,
        wall,
        sanma,
        seat: 'S' as const,
        log: [
          { kind: 'discard' as const, seat: 0, tile: nine, fromDrawn: false, riichi: false },
          { kind: 'pass' as const, seat: 1 },
        ],
      }
      renderHook(() => useMatchRound({ ...BARE, sanma, seats: linkedSeats(link) }, link))
      const rows = useLog.getState().entries
      expect(rows.filter((r) => r.key === 'log.match.pass')).toHaveLength(1)
      const pass = rows.find((r) => r.key === 'log.match.pass')!
      expect(pass).toMatchObject({ seat: 1, params: { offers: expect.arrayContaining(['pon']) } })
      const stats = actionStats(pass.stats!)
      expect(stats).toMatchObject({
        kind: 'call',
        alternatives: expect.arrayContaining([
          expect.objectContaining({ call: { kind: 'pon', from: [nine.id, nine.id] } }),
        ]),
      })
      expect(rows.filter((r) => r.seat !== 1).every((r) => !r.stats)).toBe(true)
    },
  )
  it.each(['chi', 'pon', 'minkan', 'pass'] as const)(
    'logs the awarded manual %s, not its offer, and restores the claim at its rewind',
    (kind) => {
      useLog.getState().clear()
      const wall = wallWithHands(
        ['2468m2468p9s2345z', kind === 'chi' ? '78s24689m2468p12z' : '999s24689m2468p1z'].map(
          parseTenhou,
        ),
        false,
        true,
        'logged-claim',
      )
      const situation = { ...NO_LINK, wall }
      const { result } = renderHook(() =>
        useMatchRound(
          {
            ...BARE,
            aka: true,
            seats: { modes: ['manual', 'manual', 'tsumogiri', 'tsumogiri'] },
          },
          situation,
        ),
      )
      const nine = parseTenhou('9s')[0]
      act(() => result.current.discard(result.current.hand.findIndex((t) => t.id === nine.id)))
      const offer = result.current.claim
      if (offer?.kind !== 'discard' || offer.seat !== 1) throw new Error('expected South claim')
      const calls = () =>
        useLog.getState().entries.filter((e) => e.key === 'log.match.call' && e.seat === 1)
      expect(calls()).toHaveLength(0)
      if (kind === 'pass') {
        act(() => result.current.answer({ kind }))
        expect(calls()).toHaveLength(0)
        const skipped = useLog.getState().entries.filter((r) => r.key === 'log.match.pass')
        expect(skipped).toHaveLength(1)
        expect(skipped[0]).toMatchObject({ seat: 1, params: { wind: 'S', from: 'E', tile: '9s' } })
        expect(skipped[0].tableAnnouncement).toBeUndefined()
        expect(actionStats(skipped[0].stats!)).toMatchObject({
          kind: 'call',
          alternatives: expect.arrayContaining([
            expect.objectContaining({ call: { kind: 'pon', from: [nine.id, nine.id] } }),
          ]),
        })
        return
      }
      const option = offer.options.find((op) => op.kind === kind)!
      act(() => result.current.answer({ kind, from: option.from }))
      expect(calls()).toHaveLength(1)
      const [call] = calls()
      expect(call).toMatchObject({
        tableAnnouncement: true,
        params: { kind, called: '9s', wind: 'S', from: 'E' },
      })
      const rewind = decodeSituation(new URLSearchParams(call.situation))
      expect(rewind.seat).toBe('S')
      expect(rewind.log.map((e) => e.kind)).toEqual(['discard'])
      const played = decodeSituation(new URLSearchParams(result.current.situationQuery()))
      expect(played.log.filter((e) => e.kind === 'call' && e.seat === 1)).toHaveLength(1)
    },
  )

  it.each(['kita', 'ankan'] as const)(
    'keeps the public %s announcement, but never the replacement tile, in the focused log',
    (kind) => {
      useLog.getState().clear()
      const sanma = kind === 'kita'
      const hand = parseTenhou(sanma ? '123456p23456s24z' : '1111m2468p2468s2z')
      const situation = {
        ...NO_LINK,
        sanma,
        wall: wallWithHand(0, hand, sanma, false, 'show-declaration'),
      }
      const { result } = renderHook(() => useMatchRound({ ...BARE, sanma }, situation))
      act(() => (kind === 'kita' ? result.current.kita() : result.current.kan(hand[0].id)))
      const announcements = useLog.getState().entries.filter((e) => e.tableAnnouncement)
      expect(announcements).toHaveLength(1)
      expect(announcements[0]).toMatchObject({ key: `log.match.${kind}`, seat: 0 })
      expect(announcements[0].params).toEqual(
        kind === 'kita' ? { wind: 'E' } : { wind: 'E', tile: '1m' },
      )
      expect(announcements[0].stats).toBeUndefined()
    },
  )

  it.each([false, true])(
    'matches bot calls to the native decisions, pricing bot hands only if revealed (revealed=%s)',
    (showOpponentHands) => {
      useLog.getState().clear()
      const situation = {
        ...NO_LINK,
        wall: wallWithHands(
          ['2468m2468p9s2345z', '123456m23p77s55z1z'].map(parseTenhou),
          false,
          false,
          'bot-yakuhai',
        ),
      }
      const { result } = renderHook(() =>
        useMatchRound(
          {
            ...BARE,
            showOpponentHands,
            seats: { modes: ['manual', 'efficiency', 'tsumogiri', 'tsumogiri'] },
          },
          situation,
        ),
      )
      act(() => result.current.discard(result.current.hand.findIndex((t) => t.id === HONOR + 4)))
      expect(useLog.getState().entries.find((e) => e.key === 'log.match.call')).toMatchObject({
        seat: 1,
        params: { kind: 'pon', called: '5z', wind: 'S', from: 'E' },
      })
      playToSettlement(result)
      const [round] = result.current.tenhouRounds
      const calls = round.log.filter((e) => e.kind === 'call')
      expect(calls.length).toBeGreaterThan(0)
      const rows = useLog.getState().entries.filter((e) => e.key === 'log.match.call')
      expect(rows.map((e) => [e.seat, e.params?.kind])).toEqual(
        calls.map((e) => [e.seat, e.call.kind]),
      )
      expect(rows.every((row) => row.tableAnnouncement && !row.situation)).toBe(true)
      const others = useLog.getState().entries.filter((e) => e.seat !== undefined && e.seat !== 0)
      expect(others.every((e) => !e.comparison)).toBe(true)
      for (const row of others.filter((e) =>
        ['log.match.call', 'log.match.discard'].includes(e.key),
      ))
        expect(Boolean(row.stats)).toBe(showOpponentHands)
    },
  )

  // the three bot seats now default to Balanced (previously 'ev') (`matchDefaultModes`), not 'efficiency' — an EV
  // decision runs a real push/fold search, so a full round comfortably clears the default 5s.
  // These two are the only tests in the suite that play a whole hand through React and they lose
  // most of their wall clock to the other 45 files running beside them: ~1.7s in isolation against
  // tens of seconds under a loaded run. The budget below guards against a hang, not against a
  // regression — the measurement that watches cost is `core/ev.bench.test.ts`.
  it('plays a round to its end and produces a settlement', () => {
    useLog.setState({ entries: [] })
    const { result } = renderHook(() => useMatchRound(BARE, NO_LINK))
    playToSettlement(result)

    expect(new URLSearchParams(result.current.situationQuery()).get('pao')).toBe('1')
    expect(result.current.settlement).not.toBeNull()
    const { deltas, result: rr } = result.current.settlement!
    expect(deltas.length).toBe(4)
    expect(['win', 'exhaustive', 'abort']).toContain(rr.kind)

    // every action row names its actor, which is what the log's seat filter reads; the deal and
    // the result belong to no seat, so no filter ever hides them
    const entries = useLog.getState().entries
    const discards = entries.filter((e) => e.key.startsWith('log.match.discard'))
    expect(discards.length).toBeGreaterThan(0)
    expect(new Set(discards.map((e) => e.seat))).toEqual(new Set([0, 1, 2, 3]))
    for (const row of entries.filter((e) => e.situation !== undefined)) {
      const pins = new URLSearchParams(row.situation)
      expect(pins.get('kiriage')).toBe('0')
      expect(pins.get('format')).toBe('hanchan')
    }
    expect(entries.find((e) => e.key === 'log.dealt')?.seat).toBeUndefined()
    expect(entries.find((e) => e.key === 'log.match.result')?.seat).toBeUndefined()
  }, 120_000)

  it('nextRound deals a fresh board and carries the settled points over', () => {
    const { result } = renderHook(() => useMatchRound(BARE, NO_LINK))
    playToSettlement(result)
    const settled = result.current.settlement!
    const nextPoints = settled.settlement.match.points

    act(() => result.current.nextRound())

    expect(result.current.settlement).toBeNull()
    expect(result.current.finished).toBe(false)
    expect(result.current.match.points).toEqual(nextPoints)
  }, 120_000)

  // a link carries its round in `?round=`, and a short `?wall=` is a prefix `createRound` completes
  // at random — so both the wind the board rebuilds in and the wall the export records have to come
  // from what was actually dealt, not from what the link literally spelled out
  it('a South link with a short wall mounts in South and exports the wall it dealt', () => {
    // the dealer (seat 0) is dealt a complete hand less its 5p, and draws that 5p first: one
    // answer settles the round, so nothing the random completion put past the prefix is ever played
    const full = wallWithHand(0, parseTenhou('123456789m123p5p'), false, false, 'south-link')
    const own = new Set(dealtIndices(0, 4))
    const copy = full.findIndex((t, i) => t.id === PIN + 4 && !own.has(i))
    ;[full[52], full[copy]] = [full[copy], full[52]]
    const link: Situation = { ...emptySituation(), round: 'S', wall: full.slice(0, 53) }

    const { result } = renderHook(() => useMatchRound(BARE, link))
    expect(result.current.match.prevalentWind).toBe(HONOR + 1)
    expect(result.current.claim?.kind).toBe('win')

    act(() => result.current.answer({ kind: 'tsumo' }))
    expect(result.current.settlement?.result.roundWind).toBe('S')
    const [exported] = result.current.tenhouRounds
    expect(exported.wall).toHaveLength(136)
    expect(exported.wall.slice(0, 53)).toEqual(link.wall)
  })
})
