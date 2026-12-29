import { expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import type { SeatView } from './algorithm'
import { analyzeDiscards } from './discardAnalysis'
import { HOUOU } from './evModel'
import { rankDiscards } from './ev'
import { inferHououThreats } from './hououThreat'
import { createMatch } from './match'
import { answerClaim, beginTurn, seatView } from './round'
import { replayTo } from './table'
import { parseTenhou } from './tiles'

const rules = { aka: true, sanma: false, kiriageMangan: false }
const wall = parseTenhou(
  '8s9m68p4s0m5z7p3z09p1s7m8p2s6m1p8m5p7m4z2s2z8s2p2m3s4p9324s3m1z36m7z6s1z5m396705s7p6s3m59p5m36z6s1p1s3z9s5z1m84s74z1p3z7m9s61z9m5z4s81953p25z1m2p2z6p8m1s9m2s4482m6p6z2m4z1m1z2m89p1m73p4m7s2z5s6z5m7z7s46p7z1s4p89m4p5s6m3p4z22p37s3p8s7p7634m',
)
const log = decodeLog(
  'D01zD11zD22mD31pTD03zD13zTD23zD35zTD01mTD14zD22pD37zTD04zTD15zD23zTD37mTD01pD17zD21zTD39mTD05zTD11pD24pD31pTD01sD16sD21sD32zTD05zTD17pD22pTD32zTD06mD12zD21sTD39mTD05pP1D11mD20pP1D35mP1D02mTD18mD24mD32mTD02sC30P2s2sD39sD01mTD11zTD22mTD37pC03H8p9pD04z',
)

it('prices the two late one-meld opponents on the shared native Match replay, not the closed bystander', () => {
  const { round: state, options } = replayTo(
    { wall, log, match: createMatch(false, { pao: true }) },
    rules,
    log.length,
  )
  // Resolve any replay-only pending claims, just as the live table advances
  // from the last recorded East discard to the hero's drawn tile.
  while (state.claim?.kind === 'discard') answerClaim(state, options, { kind: 'pass' })
  beginTurn(state, options, true)
  expect(state.seat).toBe(1)
  expect(state.liveWall).toHaveLength(20)
  const view = seatView(state, options, 1)
  expect(view.drawn).toEqual(parseTenhou('9p')[0])
  const threats = inferHououThreats(view)
  expect(threats.map((t) => [t.view.seat, t.open.openMelds, t.open.tenpai])).toEqual([
    [0, 1, 0.36],
    [3, 1, 0.35],
  ])
  expect(threats.every((t) => t.open.flush?.confidence === 0.25)).toBe(true)
  const evidence = analyzeDiscards(view)
  const candidate = (tile: string) =>
    evidence.candidates.find((c) => c.tile.id === parseTenhou(tile)[0].id)!
  const against = (tile: string, seat: number) =>
    candidate(tile).opponents.find((o) => o.seat === seat)!
  expect(evidence.calibration).toBe('uncalibrated')
  expect(against('5p', 0).modeledLegalRonRisk).toEqual({ value: 0, origin: 'rule' })
  expect(against('9p', 0).modeledLegalRonRisk.value).toBeGreaterThan(0)
  expect(against('9p', 0).conditionalPointsLost.value).toBeGreaterThan(0)
  expect(against('4s', 3).modeledLegalRonRisk.value).toBeGreaterThan(0)
  expect(against('4s', 3).immediateExpectedLoss.value).toBeGreaterThan(0)
  expect(against('4s', 2).modeledLegalRonRisk.value).toBeNull()
  expect(candidate('4s').defense).toMatchObject({
    scope: 'partial',
    anyRonRisk: { value: null },
    immediateExpectedLoss: { value: null },
  })
  expect(candidate('4s').defense.modeledUnionRisk.value).toBeGreaterThan(0)
  expect(candidate('4s').defense.modeledExpectedLoss.value).toBeGreaterThan(0)

  // The live policy reads the new threat too, independently of the richer
  // inspector's completion scenarios; its risk is a separate model reference.
  const policy = rankDiscards(view, { model: HOUOU, objective: 'points', exhaustive: true })
  expect(policy.some((row) => row.dealIn > 0)).toBe(true)
  expect(policy.every((row) => Number.isFinite(row.ev))).toBe(true)

  // No opponent concealed information is part of the allowed public view.
  // Poison extra hidden fields to ensure neither inference nor analysis reads them.
  const publicOnly = {
    ...view,
    players: view.players.map((p) => ({
      ...p,
      get concealed(): never {
        throw new Error('concealed opponent tiles')
      },
      get hand(): never {
        throw new Error('concealed opponent hand')
      },
    })),
  } satisfies SeatView
  expect(analyzeDiscards(publicOnly)).toEqual(evidence)
})
