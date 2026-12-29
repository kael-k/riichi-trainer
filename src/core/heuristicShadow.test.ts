import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import type { SeatView } from './algorithm'
import { handFromTenhou } from './hand'
import { heuristicShadowOf, shadowFinalOrbit, type HeuristicShadow } from './heuristicShadow'
import { seatView } from './round'
import { actionStats, replayTo } from './table'
import c419 from './testdata/heuristic-shadow-c419.json'
import { MAN, NUM_TILE_TYPES, parseTenhou, PIN, type ParsedTile } from './tiles'

const rules = { aka: true, sanma: false, kiriageMangan: false }
const round = { match: c419.match, wall: parseTenhou(c419.wall), log: decodeLog(c419.log) }
const job = { round, rules, at: c419.at }
const cut = parseTenhou('1s')[0]
const plain = (id: number): ParsedTile => ({ id, red: false })

function c419View() {
  const core = replayTo(round, rules, c419.at)
  return seatView(core.round, core.options, 3)
}

// These toy inventories isolate wall arithmetic and the actor's noten status.
// Explicitly remove opponent threats rather than relying on the historical
// omission of third-row one-meld reads in C419's real public board.
function quietToyView(view: SeatView): SeatView {
  return {
    ...view,
    players: view.players.map((p, seat) =>
      seat === view.seat ? p : { ...p, melds: [], riichi: false },
    ),
    threats: [],
  }
}

function assumeSupported(shadow: HeuristicShadow) {
  if (!shadow.supported) throw new Error(shadow.reason)
  return shadow
}

function checkMass(shadow: ReturnType<typeof assumeSupported>) {
  for (const events of Object.values(shadow.scenarios)) {
    expect(events.reduce((total, e) => total + e.probability, 0)).toBeCloseTo(1, 12)
    expect(events.every((e) => e.probability >= 0 && e.probability <= 1 + 1e-12)).toBe(true)
    for (const event of events) {
      if ('deltas' in event) {
        expect(event.deltas.reduce((sum, delta) => sum + delta, event.tableDelta)).toBeCloseTo(0)
        expect(Number.isFinite(event.placementDelta)).toBe(true)
      }
    }
  }
}

describe('heuristic final-orbit replay diagnostic', () => {
  it('keeps a legal ron with zero own draws on an actual replay without changing actionStats', () => {
    // c419 East 2. The live log ultimately contained a call before the 5m ron for 1600;
    // the shadow intentionally does not predict that call, just no-call release scenarios.
    const before = actionStats(job)
    expect(before).toMatchObject({
      policy: { kind: 'turn', decision: { action: { kind: 'discard', tile: cut.id } } },
    })
    const shadow = assumeSupported(heuristicShadowOf(job))
    expect(shadow.clock).toEqual([
      { step: 0, seat: 3, phase: 'owed-discard' },
      { step: 1, seat: 0, phase: 'draw' },
      { step: 2, seat: 1, phase: 'draw' },
    ])
    // No release still prices the one owed discard against late open threats.
    // Exhaustion consumes precisely the mass that survives that cut.
    const noRelease = shadow.scenarios['no-release']
    const immediate = noRelease.filter((event) => event.kind === 'immediate-deal-in')
    expect(immediate.length).toBeGreaterThan(0)
    expect(immediate.every((event) => event.step === 0)).toBe(true)
    const risk = immediate.reduce((sum, event) => sum + event.probability, 0)
    expect(noRelease).toHaveLength(immediate.length + 1)
    expect(noRelease.at(-1)).toMatchObject({
      kind: 'exhaustive-tenpai-unknown',
      step: 2,
      ownTenpai: true,
    })
    expect(noRelease.at(-1)!.probability).toBeCloseTo(1 - risk, 12)
    expect(shadow.scenarios['half-tsumogiri']).toContainEqual(
      expect.objectContaining({
        kind: 'own-ron',
        from: 0,
        step: 1,
        tile: plain(MAN + 4),
        deltas: [-1600, 0, 0, 1600], // Includes one honba, unlike the base payout.
      }),
    )
    expect(shadow.scenarios['half-tsumogiri']).toContainEqual(
      expect.objectContaining({
        kind: 'own-ron',
        from: 1,
        step: 2,
        tile: plain(MAN + 4),
        deltas: [0, -2900, 0, 2900], // Houtei on the last *scheduled* throw.
      }),
    )
    expect(shadow.scenarios['full-tsumogiri'].some((e) => e.kind === 'own-tsumo')).toBe(false)
    expect(actionStats(job)).toEqual(before)
    checkMass(shadow)
  })

  it('uses only the replay prefix, not future actions, wall positions or opponents’ private tiles', () => {
    const shadow = heuristicShadowOf(job)
    const prefix = { ...round, log: round.log.slice(0, job.at + 1) }
    expect(heuristicShadowOf({ ...job, round: prefix })).toEqual(shadow)
    const { round: state, options } = replayTo(round, rules, job.at)
    const live = state.liveWall.slice().reverse()
    state.liveWall = live
    const hidden = state.players[0].concealed
    ;[hidden[0], state.liveWall[0]] = [state.liveWall[0], hidden[0]]
    // No public tiles, concealed tiles of the acting seat, or wall length changed.
    expect(shadowFinalOrbit(seatView(state, options, 3), cut, { aka: true })).toEqual(shadow)
  })

  it('recomputes furiten from the candidate wait, including called-away and current discards', () => {
    const view = c419View()
    const alreadyPassed = assumeSupported(shadowFinalOrbit({ ...view, furiten: true }, cut, rules))
    // The old mid-turn flag cannot stay on after a non-riichi seat completes its discard.
    expect(alreadyPassed).toEqual(heuristicShadowOf(job))
    const calledAway = {
      ...view,
      discardHistory: [{ seat: view.seat, tile: plain(MAN + 4) }],
    }
    expect(
      assumeSupported(shadowFinalOrbit(calledAway, cut, rules)).scenarios['full-tsumogiri'],
    ).toEqual([{ kind: 'exhaustive-tenpai-unknown', step: 2, probability: 1, ownTenpai: true }])
    const swapsWaitIntoRiver = {
      ...view,
      concealed: parseTenhou('567m234p55s'),
      hand: handFromTenhou('567m234p55s', 2),
    }
    const swapped = assumeSupported(shadowFinalOrbit(swapsWaitIntoRiver, plain(MAN + 4), rules))
    expect(swapped.scenarios['full-tsumogiri'].some((e) => e.kind === 'own-ron')).toBe(false)
    expect(swapped.scenarios['full-tsumogiri'].at(-1)).toMatchObject({
      kind: 'exhaustive-tenpai-unknown',
      step: 2,
      ownTenpai: true,
    })
    expect(
      swapped.scenarios['full-tsumogiri'].every(
        (e) =>
          e.kind === 'exhaustive-tenpai-unknown' ||
          (e.kind === 'immediate-deal-in' && e.step === 0),
      ),
    ).toBe(true)
    checkMass(swapped)
  })

  it('scores no-yaku waits only where the actual draw phase supplies a yaku', () => {
    const source = c419View()
    const shape = '234m6798p45s11z'
    const meld = { kind: 'chi', tiles: parseTenhou('123m') } as const
    const view: SeatView = {
      ...source,
      concealed: parseTenhou(shape),
      hand: handFromTenhou(shape, 1),
      melds: [meld],
      discardHistory: [],
      wallLeft: 4,
    }
    const shadow = assumeSupported(shadowFinalOrbit(view, plain(PIN + 8), rules))
    // Open, with no yaku aside from the last live draw; this is not a dama-ron opportunity.
    expect(shadow.scenarios['full-tsumogiri'].some((e) => e.kind === 'own-ron')).toBe(false)
    expect(shadow.scenarios['full-tsumogiri']).toContainEqual(
      expect.objectContaining({ kind: 'own-tsumo', step: 4 }),
    )
    checkMass(shadow)
  })

  it('consumes an exact four-tile toy bag without replacement and settles a split tsumo plus sticks', () => {
    const view = quietToyView(c419View())
    const seen = new Uint8Array(NUM_TILE_TYPES).fill(4)
    seen[MAN + 4] = 3 // one completing tile
    seen[0] = 1 // three misses
    const match = { ...view.match, riichiSticks: 2 }
    const shadow = assumeSupported(
      shadowFinalOrbit({ ...view, wallLeft: 4, seen, match }, cut, { aka: false }),
    )
    expect(shadow.clock.map((phase) => phase.seat)).toEqual([3, 0, 1, 2, 3, 3])
    expect(shadow.scenarios['full-tsumogiri'].map((e) => [e.kind, e.step, e.probability])).toEqual([
      ['own-ron', 1, 0.25],
      ['own-ron', 2, 0.25],
      ['own-ron', 3, 0.25],
      ['own-tsumo', 4, 0.25],
    ])
    const awards = shadow.scenarios['no-release']
    expect(awards).toEqual([
      expect.objectContaining({ kind: 'own-tsumo', step: 4, probability: 0.25, tableDelta: -2000 }),
      { kind: 'exhaustive-tenpai-unknown', step: 4, probability: 0.75, ownTenpai: true },
    ])
    const tsumo = awards.find((e) => e.kind === 'own-tsumo')
    if (!tsumo || !('deltas' in tsumo)) throw new Error('missing tsumo payout')
    expect(tsumo.deltas[1]).toBeLessThan(tsumo.deltas[0])
    expect(tsumo.deltas[0]).toEqual(tsumo.deltas[2])
    checkMass(shadow)
  })

  it('splits exhaustive mass by whether the chosen last cut preserves structural tenpai', () => {
    const base = quietToyView(c419View())
    const shape = '67m234p159s'
    const draw1s = parseTenhou('1s')[0]
    const draw7z = parseTenhou('7z')[0]
    const cut9s = parseTenhou('9s')[0]
    const seen = new Uint8Array(NUM_TILE_TYPES).fill(4)
    seen[draw1s.id] = 3 // the sole draw that can form a pair and leave the 67m wait
    seen[draw7z.id] = 1 // three misses; no opponent can release a winning tile yet
    const view = {
      ...base,
      seen,
      wallLeft: 4,
      concealed: parseTenhou(shape),
      hand: handFromTenhou(shape, 2),
    }
    const tsumogiri = assumeSupported(shadowFinalOrbit(view, cut9s, rules))
    expect(tsumogiri.scenarios['no-release']).toEqual([
      { kind: 'exhaustive-tenpai-unknown', step: 4, probability: 1, ownTenpai: false },
    ])
    const safest = assumeSupported(
      shadowFinalOrbit(view, cut9s, { ...rules, finalDiscardPolicy: 'safest' }),
    )
    expect(safest.finalDiscardPolicy).toBe('safest')
    expect(safest.scenarios['no-release']).toEqual([
      { kind: 'exhaustive-tenpai-unknown', step: 4, probability: 0.25, ownTenpai: true },
      { kind: 'exhaustive-tenpai-unknown', step: 4, probability: 0.75, ownTenpai: false },
    ])
    checkMass(tsumogiri)
    checkMass(safest)
  })

  it('preserves known red identity and explicitly rejects unsupported and illegal phases', () => {
    const view = c419View()
    const visibleRed = {
      ...view,
      doraIndicators: [...view.doraIndicators, { id: MAN + 4, red: true }],
    }
    const shadow = assumeSupported(shadowFinalOrbit(visibleRed, cut, rules))
    expect(shadow.scenarios['full-tsumogiri'].some((e) => 'tile' in e && e.tile.red)).toBe(false)
    expect(shadowFinalOrbit(view, { ...cut, red: true }, rules)).toEqual({
      supported: false,
      reason: 'illegal-discard',
    })
    expect(shadowFinalOrbit({ ...view, forbiddenDiscards: [cut.id] }, cut, rules)).toEqual({
      supported: false,
      reason: 'illegal-discard',
    })
    expect(shadowFinalOrbit({ ...view, riichi: true }, cut, rules)).toEqual({
      supported: false,
      reason: 'riichi-not-evaluated',
    })
    expect(shadowFinalOrbit({ ...view, wallLeft: 5 }, cut, rules)).toEqual({
      supported: false,
      reason: 'outside-four-player-final-orbit',
    })
    const counts = view.hand.counts.slice()
    counts[cut.id]--
    expect(shadowFinalOrbit({ ...view, hand: { ...view.hand, counts } }, cut, rules)).toEqual({
      supported: false,
      reason: 'not-an-owed-discard',
    })
  })
})
