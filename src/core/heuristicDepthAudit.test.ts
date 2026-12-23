import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { evTurnDecision } from './algorithm'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import {
  auditHeuristicDepth,
  heuristicDepthAuditOf,
  type HeuristicDepthAudit,
} from './heuristicDepthAudit'
import { createMatch } from './match'
import { seatView } from './round'
import { actionStats, replayTo, type StatsJob } from './table'
import { parseTenhou, type TileId } from './tiles'
import { wallWithHands } from './wall'

const rules = { aka: true, sanma: false, kiriageMangan: false }
const tile = (code: string): TileId => parseTenhou(code)[0].id
// Synthetic holdout-14: South has just called a red 5p.
const redChi: StatsJob = {
  rules,
  at: 22,
  round: {
    match: createMatch(false, {
      dealer: 1,
      round: 2,
      points: [37100, 20700, 20700, 21500],
      pao: true,
    }),
    wall: parseTenhou(
      '6z7m2s90p1m98p7z94s9m94s71m2s2z3s42p9m7s2z7m4p8s6m1s1z7s0m1z2p2m06s5m82s13p3m4z1s4m6z19m57z28s3m75s6z6s88p6m9s2m3p7m2z5p5z2m7p1s68m6p1z1m76p5z1p4m2p4z73s4z1p8m6p3z5m3z497p5m7z62m5z4m1z486s33z5s32p4s5p4z4p33m5p7z1p3s6p19s9m3p62z9p8m8p8m65s4m7p3s',
    ),
    log: decodeLog(
      'D19mD29mD37mD01zD12zD29sD31zD02mD15zD29sTD32mTD02zD16zD22zTD36zD05zTD12sD24zD35pD06zD10pC21H3p4pD23m',
    ),
  },
}
// Synthetic discovery-03: deeper search genuinely keeps the longer route.
const greenPon: StatsJob = {
  rules,
  at: 12,
  round: {
    match: createMatch(false, {
      honba: 1,
      dealerRepeat: 1,
      points: [32700, 25000, 17300, 25000],
      pao: true,
    }),
    wall: parseTenhou(
      '1p4s7m3z1s28m8s06p5z01m8p6z9p87m2z63m05s9m1s6z4s795p7m5s2m7z673p3s7z4s2p91m8366p1z1m5z8p632z3m1p1z8s9m2s6m6s56m37s24p5m24p8s4m23z67m47z617s1p9s8p2z5s943m9s2p57z8m6z69s1z23s2m372s477p2m1z7s4m43p534z9s9p5m4z1p4s9p4z3m2s3p1s5p6s4m5p8m8s1m',
    ),
    log: decodeLog('D02zD12zTD21sD31mD01zTD11sD25zD31zD01pD13pD26zC32P6z6zD38p'),
  },
}
// Synthetic discovery-00: an ordinary draw facing riichi. The same safe fold should win.
const threatenedDraw: StatsJob = {
  rules,
  at: 33,
  round: {
    match: createMatch(false, {
      dealer: 1,
      round: 2,
      points: [23000, 25000, 25000, 27000],
      pao: true,
    }),
    wall: parseTenhou(
      '7s3z971m0s9p2s42p9s6z3m7s6m3s2m9p1s6z0m325s4p44s0p72m6z7p6s7m3z91s3p6z8s9p4z4m21s46m5p2z1p9m73z2s8p1z683m1p7m4z78p57z5p3s5z5m3s9p1z7p5s5z2p8s6p1m4p7s3p8s2p34m2p1m3z2m2z1s2z5p99m6p4z1p56s68m8p5m6s2m1p8s4m4s83m4p14z5m6p7z8p6s3p75z8m7p21z3p9s1m497s6p',
    ),
    log: decodeLog(
      'D13zTD29sD36zD02mD16zD26zD37zD07mD11mD24mD37mD07mD15zTD27zTD37sD08pD15zTD25mTD32mD09pTD11zTD29pD34mD03sD19pD28mD38pD06sD18sD27sTD31sD07sD12sRD22s',
    ),
  },
}
function supported(value: HeuristicDepthAudit) {
  if (!value.supported) throw new Error(value.reason)
  return value
}
function board(job: StatsJob) {
  const core = replayTo(job.round, job.rules, job.at)
  core.options.format = 'hanchan'
  return core
}
describe('replay-only Heuristic search-depth audit', () => {
  it('reproduces the valuation reversal at real turn entry points without changing live or Statistical decisions', () => {
    const core = board(redChi),
      v = seatView(core.round, core.options, 2)
    const opts = { model: HOUOU, objective: 'placement' } as const
    const before = structuredClone(redChi),
      native = evTurnDecision(v, opts),
      stats = actionStats(redChi),
      stat = rankDiscards(v, { ...opts, model: STATISTICAL })
    const r = supported(heuristicDepthAuditOf(redChi))
    for (const [decision, audited] of [
      [native, r.baseline],
      [evTurnDecision(v, { ...opts, maxShanten: 3 }), r.reference],
    ] as const) {
      expect(decision.action).toMatchObject({ kind: 'discard', tile: audited.tile })
      expect(decision.comparison?.branch).toBe(audited.branch)
    }
    expect(r.phase).toBe('after-call')
    expect(r.baseline).toMatchObject({ branch: 'push', tile: tile('3m') })
    expect(r.reference).toMatchObject({ branch: 'push', tile: tile('1p') })
    const three = r.rows.find((x) => x.tile === tile('3m'))!,
      two = r.rows.find((x) => x.tile === tile('1p'))!
    expect(three.shanten).toBe(3)
    expect(three.baseline.outlook?.exact).toBe(false)
    expect(three.reference.outlook?.exact).toBe(true)
    expect(three.baseline.ev).toBeCloseTo(1.112063543, 7)
    expect(three.reference.ev).toBeCloseTo(-0.032388227, 7)
    expect(two.shanten).toBe(2)
    expect(two.baseline).toEqual(two.reference)
    expect(two.reference.ev).toBeCloseTo(0.5370242249, 7)
    expect(r.referenceRegret).toBeCloseTo(two.reference.ev - three.reference.ev, 10)
    expect(r.rows.every((x) => x.baseline.dealIn === 0 && x.reference.dealIn === 0)).toBe(true)
    expect(v.melds[0].tiles.some((t) => t.red)).toBe(true)
    expect(r.candidateTiles.every((id) => !v.forbiddenDiscards?.includes(id))).toBe(true)
    expect(redChi).toEqual(before)
    expect(evTurnDecision(v, opts)).toEqual(native)
    expect(rankDiscards(v, { ...opts, model: STATISTICAL })).toEqual(stat)
    expect(actionStats(redChi)).toEqual(stats)
  }, 60_000)
  it('does not mistake the human’s recorded discard for the baseline choice', () => {
    const e = redChi.round.log[redChi.at]
    if (e.kind !== 'discard') throw Error('expected discard')
    const log = redChi.round.log.slice()
    log[redChi.at] = { ...e, tile: { id: tile('1p'), red: false } }
    const r = supported(heuristicDepthAuditOf({ ...redChi, round: { ...redChi.round, log } }))
    expect(r.recorded.tile).toBe(tile('1p'))
    expect(r.recorded.referenceEv).toBe(r.reference.ev)
    expect(r.recorded.baselineEv).toBeCloseTo(0.5370242249, 7)
    expect(r.baseline.tile).toBe(tile('3m'))
    expect(r.referenceRegret).toBeCloseTo(0.569412452, 7)
  }, 60_000)
  it('retains a three-shanten line favored by deeper search and ignores concealed opponent identities', () => {
    const r = supported(heuristicDepthAuditOf(greenPon))
    expect(r.baseline.tile).toBe(tile('8p'))
    expect(r.reference.tile).toBe(tile('8p'))
    expect(r.referenceRegret).toBe(0)
    const eight = r.rows.find((x) => x.tile === tile('8p'))!,
      two = r.rows.find((x) => x.tile === tile('2s'))!
    expect(eight.shanten).toBe(3)
    expect(two.shanten).toBe(2)
    expect(eight.reference.ev).toBeGreaterThan(two.reference.ev)
    const core = board(greenPon)
    core.round.liveWall.reverse()
    const other = core.round.players[0].concealed
    ;[other[0], core.round.liveWall[0]] = [core.round.liveWall[0], other[0]]
    expect(auditHeuristicDepth(seatView(core.round, core.options, 3), tile('8p'))).toEqual(r)
  }, 60_000)
  it('preserves the live fold and immediate danger on a threatened ordinary draw', () => {
    const r = supported(heuristicDepthAuditOf(threatenedDraw))
    expect(r.phase).toBe('draw')
    expect(r.baseline).toMatchObject({ branch: 'fold', tile: tile('2s') })
    expect(r.reference).toEqual(r.baseline)
    expect(r.reference.ev).toBe(r.fold.ev)
    expect(r.referenceRegret).toBe(0)
    expect(r.rows.some((x) => x.baseline.dealIn > 0)).toBe(true)
    expect(r.rows.every((x) => x.baseline.dealIn === x.reference.dealIn)).toBe(true)
  }, 60_000)
  it('rejects unsupported, malformed and illegal decisions, never fabricating a missing wall', () => {
    expect(heuristicDepthAuditOf({ ...redChi, at: 21 })).toMatchObject({
      supported: false,
      reason: 'not-a-recorded-discard',
    })
    expect(heuristicDepthAuditOf({ ...redChi, rules: { ...rules, sanma: true } })).toMatchObject({
      supported: false,
      reason: 'not-yonma',
    })
    expect(
      heuristicDepthAuditOf({
        ...redChi,
        round: { ...redChi.round, wall: redChi.round.wall.slice(0, -1) },
      }),
    ).toMatchObject({ supported: false, reason: 'invalid-full-wall' })
    const opening: StatsJob = {
      rules,
      at: 0,
      round: {
        match: createMatch(false),
        wall: wallWithHands([parseTenhou('119m19p19s123z345m')], false, true, 'depth-kyuushu'),
        log: decodeLog('D01z'),
      },
    }
    expect(heuristicDepthAuditOf(opening)).toMatchObject({
      supported: false,
      reason: 'not-a-discard-only-decision',
    })
    const core = board(redChi),
      v = seatView(core.round, core.options, 2)
    expect(auditHeuristicDepth({ ...v, preCallShanten: 2 }, tile('3m'))).toMatchObject({
      supported: false,
      reason: 'no-mixed-depth-candidates',
    })
    expect(auditHeuristicDepth(v, tile('9s'))).toMatchObject({
      supported: false,
      reason: 'illegal-discard',
    })
    expect(auditHeuristicDepth({ ...v, riichi: true }, tile('3m'))).toMatchObject({
      supported: false,
      reason: 'not-a-discard-only-decision',
    })
    const seen = v.seen.slice()
    seen[tile('3m')] = 5
    expect(auditHeuristicDepth({ ...v, seen }, tile('3m'))).toMatchObject({
      supported: false,
      reason: 'inconsistent-public-tiles',
    })
  })
})
