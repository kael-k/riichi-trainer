# What can overturn a late yakuless call comparison?

The [late yakuless replay comparison](./heuristic-yakuless-calls.md) can favor a cut
when all of its existing intervals separate from the pass line. That is conditional
evidence. Calling changes who gets the remaining draw(s) and owes a throw now. An
opponent tsumo or an unpriced ron can preempt a modeled win or change the result
that otherwise reaches the exhaustive-draw interval. Silence about those events
is not evidence that their probability is zero.

This opt-in audit stress-tests **replacing** terminal probability mass, rather than
adding another payout to a path that has already ended. The analyst supplies a
cause (opponent tsumo, unpriced ron, or either), a fraction of the exposed mass,
and a placement-utility interval for a replacement finish. Starting with the
candidate's own ordered clock:

- An opponent tsumo cannot replace anything before the first opponent draw.
- Unpriced ron can replace an outcome only after a new post-offer discard. A legal
  own tsumo ends before the final throw on that same step. Both branches are
  already conditional on the original offer surviving other ron claims.
- The allowed mass has no assumed correlation with the donor payout: replace the
  highest-impact eligible portions for each extreme. Unaffected outcomes and
  the remaining mass keep their original payments and exhaustive bounds.
- Test separation across all three release settings and both last-discard
  policies. The original signed separation also reports how much missing net
  relative placement utility would erase it. An overlap is not a recommendation.

## Frozen comparison

This table uses the #49 frozen stress sample and the unmodified payout model at
this audit's baseline. The stress settings below use a replacement utility
interval of −20 to +20 placement units. Those values and mass fractions are
chosen sensitivity probes, **not** predictions or proven bounds for the game.

| Replacement uncertainty               | Favored call | Favored pass | Abstain |
| ------------------------------------- | -----------: | -----------: | ------: |
| None (#49)                            |            5 |            3 |      40 |
| Opponent tsumo only, 5% exposed mass  |            3 |            3 |      42 |
| Opponent tsumo only, 10% exposed mass |            1 |            3 |      44 |
| Opponent tsumo only, 25% exposed mass |            0 |            1 |      47 |
| Either cause, 5% exposed mass         |            1 |            3 |      44 |
| Either cause, 10% exposed mass        |            1 |            1 |      46 |
| Either cause, 25% exposed mass        |            0 |            0 |      48 |

These are 48 call/discard alternatives, not independent matches (14 supported
stress hands out of 1,536). Archived **c433** was the one separated call in 339
other hands under #49. Its narrowest original margin was about +2.10 placement
units. A 5% probe allowing either omitted cause removes the strict preference:
passing gives the actor the last draw, while calling hands it to an opponent.
This does not show the chi was worse. It shows why the existing bound isn't
enough to promote that chi into the live policy.

Reproduce with the original native JSON boards and
`node scripts/benchmark-heuristic-yakuless.cjs corpus.json`. In addition to its
original counts the script reports the six probes. No extra dependency, new
weights, live or Statistical changes. Before policy promotion, obtain independent
evidence for the **branch-specific** missing event mass and payout bounds or
expand the short clock to model them; the sensitivity probe itself cannot supply
that evidence.
