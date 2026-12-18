import type { SeatView } from './algorithm'
import { placementProjector } from './ev'
import { HOUOU } from './evModel'
import {
  SHADOW_RELEASE,
  shadowFinalOrbit,
  shadowFinalOrbitAfterPass,
  type HeuristicShadow,
} from './heuristicShadow'
import { hououCallCuts } from './hououCall'
import { settleRound, type MatchFormat } from './match'
import { ranks, resultPoints } from './placement'
import { kuikaeDiscards, waits, type Call } from './policy'
import { claimOptions, finishTurn, seatView } from './round'
import { scoreHand } from './score'
import { shanten } from './shanten'
import { replayTo, type StatsJob } from './table'
import type { ParsedTile } from './tiles'

type Reason =
  | 'not-a-four-player-discard-offer'
  | 'outside-last-three-live-tiles'
  | 'own-pass-draw-before-last'
  | 'new-riichi-offer'
  | 'caller-in-riichi'
  | 'caller-can-ron'
  | 'no-legal-chi-or-pon'
  | 'no-yakuless-tenpai-cut'
  | 'unreplayable-offer'

type Interval = { low: number; high: number }
type SettlementBounds = { placement: Interval; points: Interval }
type ScenarioBounds = Record<Scenario, Interval>
type Shadow = Extract<HeuristicShadow, { supported: true }>
type Scenario = keyof typeof SHADOW_RELEASE

interface Branch {
  /** One ledger per release scenario for each of the two named last-discard policies. */
  outcomes: { shadow: Shadow; bounds: ScenarioBounds; pointBounds: ScenarioBounds }[]
  clock: Shadow['clock']
}

export type YakulessClaimReport =
  | { supported: false; reason: Reason }
  | {
      supported: true
      from: number
      seat: number
      offered: ParsedTile
      wallLeft: number
      exhaustivePlacement: { noten: Interval; tenpai: Interval }
      pass: Branch
      cuts: (Branch & {
        call: Call
        discard: ParsedTile
        /** Offered tile and consumed copies, physical identity included. */
        meld: readonly ParsedTile[]
        /** Whether another cut gives this meld any qualifying offensive route. */
        currentPolicyAllowsMeld: boolean
        comparison: 'call-over-pass' | 'pass-over-call' | 'abstain'
      })[]
    }

const reject = (reason: Reason): YakulessClaimReport => ({ supported: false, reason })
const RELEASES = Object.keys(SHADOW_RELEASE) as Scenario[]
const LAST_POLICIES = ['tsumogiri', 'safest'] as const
const EPS = 1e-9

/** Opt-in diagnostics only. Index the discarder, not a logged claim; bots need not log passes.
 * Open yakuless tenpai is not credited with ordinary ron/tsumo. The scope is the last 1–3 live
 * tiles, no further calls/declarations, every supported actor draw must be the final live draw.
 * Both ledgers condition on the offer surviving other ron claims. The call is conditional
 * on being awarded: the shadow does not infer competing calls, an ippatsu interruption
 * benefit, or another seat winning elsewhere. */
export function heuristicYakulessCallOf(
  job: StatsJob & { seat: number },
  { format = 'hanchan' }: { format?: MatchFormat } = {},
): YakulessClaimReport {
  const source = job.round.log[job.at]
  if (
    job.rules.sanma ||
    source?.kind !== 'discard' ||
    !Number.isInteger(job.seat) ||
    job.seat < 0 ||
    job.seat > 3 ||
    job.seat === source.seat
  ) {
    return reject('not-a-four-player-discard-offer')
  }
  if (source.riichi) return reject('new-riichi-offer')
  const from = source.seat
  const { seat } = job
  const core = replayTo(job.round, job.rules, job.at)
  const { round } = core
  if (round.ended || round.claim || round.seat !== from || round.log.length !== job.at) {
    return reject('unreplayable-offer')
  }
  const wallLeft = round.liveWall.length
  if (wallLeft < 1 || wallLeft > 3) return reject('outside-last-three-live-tiles')
  if (
    !round.players[from].concealed.some((t) => t.id === source.tile.id && t.red === source.tile.red)
  ) {
    return reject('unreplayable-offer')
  }
  if (round.players[seat].riichiAt !== undefined) return reject('caller-in-riichi')
  const passDistance = (seat - from + 4) % 4
  if (passDistance < wallLeft) return reject('own-pass-draw-before-last')

  // Capture the real public throw before reactions. Never read which opponent might actually
  // win, call or draw here. Native claimOptions checks the acting seat only, including furiten.
  const snapshot: { view?: SeatView; calls?: ReturnType<typeof claimOptions> } = {}
  finishTurn(
    round,
    { ...core.options, claims: false, wins: false, calls: false },
    { tile: source.tile, fromDrawn: source.fromDrawn },
    false,
    (state) => {
      const offered = state.discards.at(-1)?.tile
      if (offered?.id !== source.tile.id || offered.red !== source.tile.red) return
      snapshot.view = { ...seatView(state, core.options, seat) }
      snapshot.calls = claimOptions(
        state,
        { ...core.options, claims: true, wins: true, calls: true },
        seat,
        source.tile,
        from,
      )
    },
  )
  const { view, calls } = snapshot
  if (!view || !calls) return reject('unreplayable-offer')
  if (calls.some(({ kind }) => kind === 'ron')) return reject('caller-can-ron')
  const melds = calls.flatMap(({ kind, from: tiles }) =>
    kind === 'chi' || kind === 'pon' ? [{ kind, from: tiles }] : [],
  )
  if (melds.length === 0) return reject('no-legal-chi-or-pon')

  const candidates = melds.flatMap((call) => {
    const usual = hypotheticalChiPonView(view, from, source.tile, call)
    const keepRed: Call = { ...call, keepRed: true }
    const altern = hypotheticalChiPonView(view, from, source.tile, keepRed)
    const physicalChoices =
      usual.melds.at(-1)!.tiles.some((tile) => tile.red) ===
      altern.melds.at(-1)!.tiles.some((tile) => tile.red)
        ? [{ call, after: usual }]
        : [
            { call, after: usual },
            { call: keepRed, after: altern },
          ]
    return physicalChoices.flatMap(({ call: variant, after }) => {
      const legal = after.concealed.filter(({ id }) => !after.forbiddenDiscards?.includes(id))
      const offensive = hououCallCuts(after, [...new Set(legal.map(({ id }) => id))])
      const currentPolicyAllowsMeld = [...offensive.values()].some(
        ({ distance }) => distance <= shanten(view.hand),
      )
      return legal
        .filter(({ id, red }, i) => legal.findIndex((t) => t.id === id && t.red === red) === i)
        .flatMap((discard) =>
          yakulessTenpai(after, discard)
            ? [{ call: variant, after, discard, currentPolicyAllowsMeld }]
            : [],
        )
    })
  })
  if (candidates.length === 0) return reject('no-yakuless-tenpai-cut')

  const bounds = [settlementBounds(view, format, false), settlementBounds(view, format, true)]
  const pass = branch(
    LAST_POLICIES.map((finalDiscardPolicy) =>
      shadowFinalOrbitAfterPass(view, from, { ...job.rules, format, finalDiscardPolicy }),
    ),
    bounds,
    seat,
  )
  if (!pass) return reject('unreplayable-offer')
  const cuts = candidates.flatMap(({ call, after, discard, currentPolicyAllowsMeld }) => {
    const price = branch(
      LAST_POLICIES.map((finalDiscardPolicy) =>
        shadowFinalOrbit(after, discard, { ...job.rules, format, finalDiscardPolicy }),
      ),
      bounds,
      seat,
    )
    if (!price) return []
    return [
      {
        ...price,
        call,
        discard,
        meld: after.melds.at(-1)!.tiles,
        currentPolicyAllowsMeld,
        comparison: dominates(price, pass)
          ? ('call-over-pass' as const)
          : dominates(pass, price)
            ? ('pass-over-call' as const)
            : ('abstain' as const),
      },
    ]
  })
  return cuts.length > 0
    ? {
        supported: true,
        from,
        seat,
        offered: source.tile,
        wallLeft,
        exhaustivePlacement: { noten: bounds[0].placement, tenpai: bounds[1].placement },
        pass,
        cuts,
      }
    : reject('unreplayable-offer')
}

/** Match the engine's known-copy transfer, including an offered red, and keep the called
 * tile in public history only (its visible copy moves from the river into the meld). */
export function hypotheticalChiPonView(
  view: SeatView,
  from: number,
  tile: ParsedTile,
  call: Call,
): SeatView {
  const concealed = [...view.concealed]
  const tiles = [tile]
  const counts = view.hand.counts.slice()
  for (const id of call.from) {
    const preferred = concealed.findIndex((t) => t.id === id && t.red === !call.keepRed)
    const index = preferred >= 0 ? preferred : concealed.findIndex((t) => t.id === id)
    tiles.push(concealed.splice(index, 1)[0])
    counts[id]--
  }
  const melds = [...view.melds, { kind: call.kind, tiles: tiles.sort((a, b) => a.id - b.id) }]
  return {
    ...view,
    hand: { counts, melds: view.hand.melds + 1 },
    concealed,
    melds,
    drawn: undefined,
    forbiddenDiscards: view.noKuikae ? kuikaeDiscards(tile.id, call) : undefined,
    players: view.players.map((player, seat) =>
      seat === view.seat
        ? { ...player, melds }
        : seat === from
          ? { ...player, river: player.river.slice(0, -1) }
          : player,
    ),
  }
}

function yakulessTenpai(view: SeatView, discard: ParsedTile): boolean {
  const counts = view.hand.counts.slice()
  counts[discard.id]--
  const structural = waits({ ...view.hand, counts }, false)
  if (structural.length === 0) return false
  const concealed = [...view.concealed]
  concealed.splice(
    concealed.findIndex((t) => t.id === discard.id && t.red === discard.red),
    1,
  )
  // Classify ordinary yaku independent of visibility. A dead but yaku-bearing wait is not
  // yakuless. Dora alone never creates yaku. The actual shadow separately sees live copies,
  // furiten and genuine situational yaku (e.g. houtei on the final opponent discard).
  return !structural.some((id) =>
    [false, true].some(
      (tsumo) =>
        scoreHand({
          concealed: [...concealed, { id, red: false }],
          melds: [...view.melds],
          ctx: {
            round: view.prevalentWind,
            seat: view.seatWind,
            winTile: id,
            tsumo,
            riichi: false,
            doubleRiichi: false,
            ippatsu: false,
            haitei: false,
            houtei: false,
            rinshan: false,
            chankan: false,
          },
          doraIndicators: [],
          uraIndicators: [],
          kita: 0,
          rules: { sanma: false, honba: 0, kiriageMangan: view.kiriageMangan },
        }) !== null,
    ),
  )
}

function settlementBounds(
  view: SeatView,
  format: MatchFormat,
  ownTenpai: boolean,
): SettlementBounds {
  const project = placementProjector(view, HOUOU)
  const baseline = project(view.match.points)
  const fixed = view.players.flatMap(({ riichi }, seat) =>
    (seat === view.seat ? ownTenpai : riichi) ? [seat] : [],
  )
  const unknown = view.players.flatMap(({ riichi }, seat) =>
    seat !== view.seat && !riichi ? [seat] : [],
  )
  const all = Array.from({ length: 2 ** unknown.length }, (_, mask) => {
    const tenpai = [...fixed, ...unknown.filter((_, i) => (mask & (1 << i)) !== 0)]
    const settled = settleRound(
      view.match,
      { ended: 'exhaustive', tenpai },
      { sanma: false, format },
    )
    const points = settled.match.points
    const utility = settled.over
      ? resultPoints(points[view.seat], ranks(points)[view.seat], false)
      : project(points)
    return {
      placement: utility - baseline,
      points: points[view.seat] - view.match.points[view.seat],
    }
  })
  const range = (values: number[]) => ({ low: Math.min(...values), high: Math.max(...values) })
  return {
    placement: range(all.map((row) => row.placement)),
    points: range(all.map((row) => row.points)),
  }
}

function branch(
  shadows: HeuristicShadow[],
  bounds: SettlementBounds[],
  seat: number,
): Branch | null {
  if (shadows.some((shadow) => !shadow.supported)) return null
  const resolved = shadows as Shadow[]
  return {
    clock: resolved[0].clock,
    outcomes: resolved.map((shadow) => {
      const priced = RELEASES.map((name) => {
        const placement = { low: 0, high: 0 }
        const points = { low: 0, high: 0 }
        for (const event of shadow.scenarios[name]) {
          const ranges =
            'placementDelta' in event
              ? {
                  placement: { low: event.placementDelta, high: event.placementDelta },
                  points: { low: event.deltas[seat], high: event.deltas[seat] },
                }
              : bounds[event.ownTenpai ? 1 : 0]
          placement.low += ranges.placement.low * event.probability
          placement.high += ranges.placement.high * event.probability
          points.low += ranges.points.low * event.probability
          points.high += ranges.points.high * event.probability
        }
        return { name, placement, points }
      })
      return {
        shadow,
        bounds: Object.fromEntries(
          priced.map(({ name, placement }) => [name, placement]),
        ) as ScenarioBounds,
        pointBounds: Object.fromEntries(
          priced.map(({ name, points }) => [name, points]),
        ) as ScenarioBounds,
      }
    }),
  }
}

function dominates(a: Branch, b: Branch): boolean {
  return a.outcomes.every(({ bounds }, i) =>
    RELEASES.every((name) => bounds[name].low > b.outcomes[i].bounds[name].high + EPS),
  )
}
