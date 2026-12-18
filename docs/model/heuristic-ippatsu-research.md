# Ippatsu interruption: replay evidence

The engine removes ippatsu after a completed call, but the Heuristic currently
compares call and pass without an explicit interruption term. This is a
measurement tool, not a change to either evaluator. It asks two separate
questions about the same native four-player replays:

1. Was an opponent's ippatsu active and was a chi or pon available to this seat?
   Use the native discard-claim snapshot, including the riichi declaration
   discard. Exclude observed rons on that very tile because ron has priority.
   Exclude callers with a legal ron on the offer. Opportunities on a frame
   with an observed competing call are counted as opportunities, not a claim
   that they would win priority. No kan branches are modeled.
2. If an ippatsu win was actually recorded later in this active window, how
   many extra points did the yaku add on that exact win? Re-score the same
   recorded physical tiles, ura, context and payments twice, with and without
   ippatsu. Keep the winner, payer(s), and scoring rules fixed. For these
   labeled cases only, also reconstruct the candidate chi/pon to check that it
   clears the flag, and inspect the existing Heuristic call-versus-pass prices.

The second step uses recorded private data **after the win** for an outcome
label only. Call discovery and existing-model prices use the actor's normal
replay view. The label is neither the expected value of interrupting nor
savings the caller could have guaranteed. A real call changes turn order and
owes a discard, and the actual win might no longer happen. A call cannot
interrupt a ron that has priority on the tile already being offered.

## Counts

| Frozen cohort         | Hands | Active windows on an offered discard | Legal offer-seat rows | Wins with ippatsu active | Increased payout | Later ippatsu label on offer-seat row | Prospective caller personally paid extra |
| --------------------- | ----: | -----------------------------------: | --------------------: | -----------: | ---------------: | ------------------------------------: | ---------------------------------------: |
| Previous 24-match set |   243 |                                  840 |                   185 |           23 |               21 |                                    15 |                                       10 |
| Threat stress set     | 1,536 |                                5,531 |                 1,408 |          188 |              167 |                                   131 |                                       75 |

A hand can contribute multiple windows, seats, or choices. These are simulated
lineups, not estimates for human play. In the stress set, 21 ippatsu wins paid
no extra points. In the previous set, `self-2/4`, log index 26: seat 1 could
chi 6s and the existing model priced that chi 0.526 placement units below
pass. On the recorded route (pass), seat 1 later paid an extra 3,800 points
on seat 0's ippatsu ron. An alternative chi interrupts ippatsu in the engine,
but the 3,800 is **not** the effect of the chi. It is the premium on the
recorded outcome, with that outcome held fixed.

## Next decision test

Compare pass and a successfully executed call through the remaining ippatsu
window on the same public clock, including the caller's owed discard. Test
a live window against an otherwise identical expired window and a ron that
preempts a call. An interruption term must use the marginal payment at the
estimated han/fu/limit, not add a fixed han's worth to the existing payout
average (that average already includes ippatsu). Include cases where the
turn change is harmful. No blanket preference for calling survives this test
on the basis of observed premiums alone.

To reproduce, use either native array of `{seed, profile, round}` from the
final-discard audit:

```sh
IPPATSU_REPLAY_INPUT=/absolute/path/stress-1536.json \
IPPATSU_REPLAY_OUTPUT=/absolute/path/ippatsu-audit.json \
  npm test -- src/core/ippatsuReplayAudit.test.ts
```

Use `round46-controls.json` for the earlier replay set.
