import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { createMatch } from './match'
import { answerClaim, createRound, replayLog, type LogEntry, type RoundOptions } from './round'
import { parseTenhou, SOU } from './tiles'
import { wallWithHands } from './wall'

// The reported /match link: East has just discarded 5s, manual South holds 46s,
// and the actual default EV policy of West (234678m247p2255s) chooses pon.
const wall = parseTenhou(
  '1357135723462468m24681357p78m243579p5s123z46s56z7p225136s247z5s75z9p4z78s9p3s9m4z3s96m76s2m3s9p9m1z9s546p98s165p7s2p6s5z117s6z4s17z88p51m2949s4p5z8m5s5m6z6p36z1p1z1s9m3z1p2z3p84s8m28p4m8s7m7z34m3z7p2m2z16m4z2s3p',
)
const opts: RoundOptions = {
  sanma: false,
  aka: false,
  calls: true,
  wins: true,
  riichi: true,
  claims: true,
  calledKan: true,
  noKuikae: true,
  match: createMatch(false),
  algorithms: ['ev', 'manual', 'ev', 'ev'],
}
const opening = decodeLog('D05s')
const chi = { kind: 'chi' as const, from: [SOU + 3, SOU + 5] }
const five = SOU + 4

describe('simultaneous discard claims', () => {
  it.each(['chi', 'pass'] as const)('West gets pon when South chooses %s', (choice) => {
    const state = createRound(wall, 4, opts)
    expect(replayLog(state, opts, opening)).toBe(1)
    expect(state.claim).toMatchObject({ seat: 1, options: expect.arrayContaining([chi]) })
    const events = answerClaim(state, opts, choice === 'chi' ? chi : { kind: 'pass' })
    expect(events).toMatchObject([{ kind: 'call', seat: 2, meld: { kind: 'pon' } }])
    expect(state.seat).toBe(2)
    expect(state.players[1].melds).toEqual([])
    expect(state.players[0].river).toEqual([])
    expect(state.players[2].melds[0].tiles.map((tile) => tile.id)).toEqual([five, five, five])
    // Only the awarded meld is recorded (and an explicit pass if any).
    const restored = createRound(wall, 4, opts)
    expect(replayLog(restored, opts, state.log)).toBe(state.log.length)
    expect(restored.log).toEqual(state.log)
    expect(restored.seat).toBe(2)
  })

  it('can report an explicit private pass before the public award; never emits an inferred one', () => {
    const options = { ...opts, reportPrivatePasses: true }
    const live = createRound(wall, 4, options)
    replayLog(live, options, opening)
    expect(answerClaim(live, options, { kind: 'pass' })).toMatchObject([
      { kind: 'pass', seat: 1, from: 0, at: 1, offered: [chi] },
      { kind: 'call', seat: 2, meld: { kind: 'pon' } },
    ])
    const bare = createRound(wall, 4, options)
    const events: string[] = []
    replayLog(
      bare,
      options,
      live.log.filter((e) => e.kind !== 'pass'),
      (event) => events.push(event.kind),
    )
    expect(events).not.toContain('pass')
    expect(events).toContain('call')
  })
  it('preserves the awarded chi in a native log from before the priority fix', () => {
    const state = createRound(wall, 4, opts)
    const legacy: LogEntry[] = [...opening, { kind: 'call', seat: 1, from: 0, call: chi }]
    expect(replayLog(state, opts, legacy)).toBe(legacy.length)
    expect(state.log).toEqual(legacy)
    expect(state.seat).toBe(1)
    expect(state.players[1].melds[0].kind).toBe('chi')
    expect(state.players[2].melds).toEqual([])
  })

  // One physical wall gives South chi, West daiminkan and North a legal ron on 5s.
  // Manual answers isolate arbitration; neither the prompt order nor a losing call mutates play.
  const allManual: RoundOptions = { ...opts, algorithms: Array(4).fill('manual') }
  const triple = wallWithHands(
    ['13579m13579p5s12z', '2468m2468p46s345z', '234678m24p555s12z', '123m123p12346s11z'].map(
      parseTenhou,
    ),
    false,
    false,
    'three-claims',
  )
  const kan = { kind: 'minkan' as const, from: [five, five, five] }
  it.each([
    ['chi only', false, false, 1, 'chi'],
    ['daiminkan over chi', true, false, 2, 'minkan'],
    ['ron over both', true, true, 3, 'win'],
  ] as const)('%s', (_name, wantsKan, wantsRon, winner, expected) => {
    const state = createRound(triple, 4, allManual)
    expect(replayLog(state, allManual, opening)).toBe(1)
    expect(state.claim?.seat).toBe(1)
    answerClaim(state, allManual, chi)
    expect(state.claim?.seat).toBe(2)
    answerClaim(state, allManual, wantsKan ? kan : { kind: 'pass' })
    expect(state.claim?.seat).toBe(3)
    const events = answerClaim(state, allManual, wantsRon ? { kind: 'ron' } : { kind: 'pass' })
    if (wantsRon) {
      expect(state.win?.seat).toBe(winner)
      expect(state.players.every((p) => p.melds.length === 0)).toBe(true)
    } else {
      expect(events[0]).toMatchObject({ kind: 'call', seat: winner, meld: { kind: expected } })
      expect(state.players.flatMap((p) => p.melds)).toHaveLength(1)
      expect(state.seat).toBe(winner)
      expect(state.doraIndicators).toHaveLength(wantsKan ? 2 : 1)
    }
  })
})
