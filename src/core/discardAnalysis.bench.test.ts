import { describe, expect, it } from 'vitest'
import {
  analyzeDiscardSnapshot,
  captureDiscardAnalysis,
  type DiscardAnalysisSnapshot,
} from './discardAnalysis'
import { beginTurn, createRound, seatView, type RoundOptions } from './round'
import { createMatch } from './match'
import { handFromTenhou } from './hand'
import { parseTenhou } from './tiles'

declare const process: { env: Record<string, string | undefined> }

/** Opt-in cloud/desktop CPU measurement; no mobile latency claim or CI budget.
 * DISCARD_ANALYSIS_BENCH=1 npx vitest run src/core/discardAnalysis.bench.test.ts --disable-console-intercept
 */
describe.runIf(process.env.DISCARD_ANALYSIS_BENCH)('complete discard analysis CPU cost', () => {
  it('measures seeded deals and deterministic candidate controls', () => {
    for (const sanma of [false, true]) {
      const players = sanma ? 3 : 4
      const options: RoundOptions = {
        sanma,
        aka: true,
        calls: true,
        riichi: true,
        wins: false,
        match: createMatch(sanma),
      }
      const jobs = Array.from({ length: 10 }, (_, i) => {
        const state = createRound([], players, options, `discard-analysis-bench-${i}`)
        beginTurn(state, options)
        return captureDiscardAnalysis(seatView(state, options, 0))
      })
      // Two physical-copy ready controls and two progressively difficult shapes.
      for (const hand of [
        '123789p123789s05p',
        '123456p246789s55z',
        '123456p2489s1155z',
        '135789p24689s155z',
      ]) {
        const state = createRound([], players, options, 'discard-analysis-bench-controlled')
        state.players[0].hand = handFromTenhou(hand)
        state.players[0].concealed = parseTenhou(hand)
        state.players[0].drawn = state.players[0].concealed.at(-1)
        state.doraIndicators = parseTenhou('7z')
        state.visible = new Uint8Array(34)
        state.visible[33] = 1
        state.liveWall.length = players * 8
        jobs.push(captureDiscardAnalysis(seatView(state, options, 0)))
      }
      // Also price the complete candidate list with every opposing seat in
      // a declared-riichi state. Same public inventory, no hidden hands accessed.
      const threatened = jobs.slice(-4).map((job) => ({
        ...job,
        view: {
          ...job.view,
          turn: 12,
          threats: job.view.players.flatMap((_, seat) =>
            seat === job.view.seat ? [] : [{ seat, discards: [], passed: [], riichiTurn: 6 }],
          ),
          players: job.view.players.map((p, seat) => ({ ...p, riichi: seat !== job.view.seat })),
        },
      }))
      for (const job of [...jobs, ...threatened]) analyzeDiscardSnapshot(job)
      const measure = (jobs: DiscardAnalysisSnapshot[]) =>
        jobs
          .map((job) => {
            const started = performance.now()
            expect(analyzeDiscardSnapshot(job).candidates.length).toBeGreaterThan(0)
            return performance.now() - started
          })
          .sort((a, b) => a - b)
      for (const [label, times] of [
        ['ordinary', measure(jobs)],
        ['all threats', measure(threatened)],
      ] as const) {
        const p = (fraction: number) => times[Math.ceil(times.length * fraction) - 1].toFixed(1)
        console.log(
          `${sanma ? 'sanma' : 'yonma'} ${label} n=${times.length}, CPU p50=${p(0.5)}ms p95=${p(0.95)}ms`,
        )
      }
    }
  }, 30_000)
})
