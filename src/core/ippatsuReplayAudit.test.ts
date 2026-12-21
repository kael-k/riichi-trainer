// @vitest-environment node
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { rankCalls } from './ev'
import { HOUOU } from './evModel'
import { settleRound } from './match'
import {
  canChi,
  claimOptions,
  seatView,
  type LogEntry,
  type RoundState,
  type WinRecord,
} from './round'
import { scoreHand } from './score'
import { replayTo, type RecordedRound } from './table'
import { HONOR, parseTenhou, tileCode } from './tiles'

const RULES = { sanma: false, aka: true, kiriageMangan: false, format: 'hanchan' } as const

/** Outcome label on an observed win, never a feature for a caller or an estimate of call EV. */
function ippatsuPremium(match: RoundState['match'], win: WinRecord) {
  if (!win.ctx.ippatsu) return null
  const inputs = {
    concealed: win.concealed,
    melds: win.melds,
    doraIndicators: win.doraIndicators,
    uraIndicators: win.uraIndicators,
    kita: win.kita,
    rules: { ...RULES, honba: match.honba },
  }
  // Re-run both arms so that pausing history or reconstructing physical copies incorrectly
  // cannot silently turn a different hand into the comparison baseline.
  const observed = scoreHand({ ...inputs, ctx: win.ctx })
  const noIppatsu = scoreHand({ ...inputs, ctx: { ...win.ctx, ippatsu: false } })
  if (!observed || !noIppatsu || observed.payments.total !== win.score.payments.total) {
    throw new Error('could not reproduce the observed winning hand')
  }
  const settle = (score: typeof observed) =>
    settleRound(
      match,
      { ended: 'win', win: { seat: win.seat, from: win.from, payments: score.payments } },
      RULES,
    ).match.points
  const without = settle(noIppatsu)
  const deltas = settle(observed).map((p, seat) => p - without[seat])
  return { winner: win.seat, from: win.from, pointPremium: deltas[win.seat], deltas }
}

it('measures only the extra points of a real ippatsu, including a zero premium at a cap', () => {
  const concealed = parseTenhou('123m123p123789s11z')
  const base = {
    winTileRed: false,
    concealed,
    melds: [],
    doraIndicators: [],
    uraIndicators: [],
    kita: 0,
    ctx: {
      round: HONOR,
      seat: HONOR + 1,
      winTile: parseTenhou('3m')[0].id,
      tsumo: false,
      riichi: true,
      doubleRiichi: false,
      ippatsu: true,
      rinshan: false,
      chankan: false,
      haitei: false,
      houtei: false,
    },
  }
  const match = {
    prevalentWind: HONOR,
    round: 1,
    honba: 1,
    dealer: 0,
    dealerRepeat: 0,
    riichiSticks: 1,
    points: [25000, 24000, 25000, 25000],
  }
  const score = scoreHand({ ...base, rules: { sanma: false, honba: 1, kiriageMangan: false } })!
  const measured = ippatsuPremium(match, { ...base, seat: 1, from: 0, score })!
  expect(measured.pointPremium).toBeGreaterThan(0)
  expect(measured.deltas).toEqual([-measured.pointPremium, measured.pointPremium, 0, 0])
  const capped = { ...base, doraIndicators: [HONOR + 3, HONOR + 3] }
  const cappedScore = scoreHand({
    ...capped,
    rules: { sanma: false, honba: 1, kiriageMangan: false },
  })!
  expect(
    ippatsuPremium(match, { ...capped, seat: 1, from: 0, score: cappedScore })?.pointPremium,
  ).toBe(0)
  expect(
    ippatsuPremium(match, {
      ...base,
      seat: 1,
      from: 0,
      score,
      ctx: { ...base.ctx, ippatsu: false },
    }),
  ).toBeNull()
})

const input = process.env.IPPATSU_REPLAY_INPUT
const output = process.env.IPPATSU_REPLAY_OUTPUT
it.skipIf(!input || !output)(
  'measures legal ippatsu-breaking opportunities in native 4p replays',
  () => {
    const boards = JSON.parse(readFileSync(input!, 'utf8')) as {
      seed: string
      profile: string
      round: RecordedRound
    }[]
    if (boards.length === 0) throw new Error('no native four-player boards')
    const cohort = {
      hands: boards.length,
      windows: 0,
      blockedByObservedRon: 0,
      competingObservedCall: 0,
      incompletePrefix: 0,
      unreachable: 0,
      eligibleOffers: 0,
      moments: 0,
    }
    const rows = []
    const ippatsuWins = []
    for (const { seed, profile, round } of boards) {
      // Start with an observed log outcome, but keep it out of the public call enumeration.
      const last = round.log.at(-1)
      const finish =
        last?.kind === 'win' ? replayTo(round, RULES, round.log.length).round : undefined
      if (last?.kind === 'win' && !finish?.win)
        throw new Error(`native winner not reproduced: ${seed}`)
      const premium = finish?.win ? ippatsuPremium(finish.match, finish.win) : null
      if (premium) ippatsuWins.push({ seed, ...premium })

      // Cheap public prefix screen. Native replay verifies actual still-active flags below.
      const activeRiichi = new Set<number>()
      for (const [at, event] of round.log.entries()) {
        if (event.kind !== 'discard') {
          if (
            event.kind === 'call' ||
            event.kind === 'ankan' ||
            event.kind === 'kakan' ||
            event.kind === 'kita'
          )
            activeRiichi.clear()
          continue
        }
        if (event.riichi) activeRiichi.add(event.seat)
        else activeRiichi.delete(event.seat)
        if (activeRiichi.size === 0) continue
        cohort.windows++
        const next = round.log.slice(at + 1).find((entry) => entry.kind !== 'pass')
        if (next?.kind === 'win' && next.from === event.seat) {
          cohort.blockedByObservedRon++
          continue
        }
        if (next?.kind === 'call') cohort.competingObservedCall++
        const prefix = { ...round, log: round.log.slice(0, at + 1) }
        const core = replayTo(prefix, RULES, prefix.log.length)
        if (core.round.log.length !== prefix.log.length) {
          cohort.incompletePrefix++
          continue
        }
        const active = core.round.players.flatMap((p, seat) => (p.ippatsu ? [seat] : []))
        expect(active).toEqual([...activeRiichi].sort((a, b) => a - b))
        if (core.round.claim?.kind !== 'discard') {
          cohort.unreachable++
          continue
        }
        let any = false
        for (const [seat, player] of core.round.players.entries()) {
          if (seat === event.seat || player.riichiAt !== undefined) continue
          const claims = claimOptions(core.round, core.options, seat, event.tile, event.seat)
          if (claims.some((claim) => claim.kind === 'ron')) continue
          const legal = claims.filter((claim) => claim.kind === 'chi' || claim.kind === 'pon')
          if (legal.length === 0) continue
          any = true
          cohort.eligibleOffers++
          const view = seatView(core.round, core.options, seat)
          // This optional label holds the eventual observed win fixed and removes one yaku.
          // A real call would perturb turn order and could change the outcome altogether.
          const label =
            premium &&
            active.includes(premium.winner) &&
            next?.kind !== 'call' &&
            // A later discard by this winner means the observed win belongs to a different window.
            !round.log
              .slice(at + 1, -1)
              .some((e) => e.kind === 'discard' && e.seat === premium.winner)
              ? { ...premium, actorPaidExtra: -premium.deltas[seat] }
              : null
          const eligible = label
            ? rankCalls(view, event.tile, canChi(core.round, core.options, seat, event.seat), {
                model: HOUOU,
                objective: 'placement',
              })
            : []
          const pass = eligible.find((rank) => rank.call === null)
          const priced = legal.flatMap((c) => {
            const scored = eligible.find(
              (r) => r.call?.kind === c.kind && r.call.from.join() === c.from.join(),
            )
            return scored && pass ? [{ kind: c.kind, deltaVsPass: scored.ev - pass.ev }] : []
          })
          // Verify reopening the recorded pass as each legal chi/pon through the engine.
          // This probe consumes no later log events and only checks the interruption.
          if (label)
            for (const choice of legal) {
              if (choice.kind !== 'chi' && choice.kind !== 'pon')
                throw new Error('unsupported probe')
              const move: LogEntry = {
                kind: 'call',
                seat,
                from: event.seat,
                call: { kind: choice.kind, from: choice.from },
              }
              const alternative = { ...round, log: [...prefix.log, move] }
              const fork = replayTo(alternative, RULES, alternative.log.length).round
              expect(fork.log).toHaveLength(alternative.log.length)
              expect(fork.log.at(-1)).toMatchObject(move)
              expect(fork.seat).toBe(seat)
              expect(fork.players.every((p) => !p.ippatsu)).toBe(true)
            }
          rows.push({
            seed,
            profile,
            at,
            seat,
            from: event.seat,
            wall: view.wallLeft,
            active,
            tile: tileCode(event.tile.id, event.tile.red),
            choices: legal.map((c) => c.kind),
            priced,
            actualNext: next?.kind,
            label,
          })
        }
        if (any) cohort.moments++
      }
    }
    expect(cohort.incompletePrefix).toBe(0)
    expect(rows.length).toBeGreaterThan(0)
    writeFileSync(output!, JSON.stringify({ cohort, ippatsuWins, rows }) + '\n')
  },
  1_200_000,
)
