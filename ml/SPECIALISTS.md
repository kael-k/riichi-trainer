# Avoid Last and Play for First: discard-policy pilots

**Experimental, not validated strength.** The subsequent integration exposes the same fitted policies in supported app controls and the local `/ml/` preview; see [model selection and fallback guide](../docs/model/learned.md). The data and results in this card are from the original #98 experiment. Both models
learn from the same source games. Avoid Last rewards any first, second or third
finish equally. Play for First rewards only first. Neither objective assigns a
bonus for hand points by itself. For one physical discard, the three models
display the same offensive, defensive, net-points and placement forecasts.
Only the fitted choice distribution and the objective applied to the four rank
probabilities change.

## Fit and safety boundary

Start from a fresh **unweighted** legal-set imitation model, fitted to all
recorded choices with equal weight. This is a real comparator, not the original
Balanced policy: Balanced gives a first-place finish about 2.72 times the
weight of a fourth. Both use the same 79 public columns. Frozen Balanced and
its forecast heads are unchanged.

Each specialist takes one independent, regularized **natural policy-gradient
step** from this control. For a logged choice, the observed reward is 0 or 1.
An auxiliary four-rank forecast uses 13 public, candidate-invariant state
features (including current scores, round and seat) to predict the result
already expected before the choice. This baseline is out-of-fold by whole
training game, in three folds; it never supplies a label for a different cut.
The terminal reward minus the baseline is the observed advantage proxy. Each
game has equal total weight for this step, not each observation.

The logit change has 27 coefficients per objective: nine action features
(shanten, ukeire, tenpai outs, retained bonus, value pairs, furiten wait, unsafe
riichi exposure, visible copies and centrality), repeated for late play and
late play close in points to the relevant placing. The last interaction tapers
with the gap to **last** or **first**, respectively. For each state the gradient
uses the chosen action's feature minus its behavior-weighted mean among
supported alternatives. The fitted behavior policy supplies the approximate
Fisher matrix, not an oracle for unobserved returns. Damping is 0.00015;
the full step is scaled down if its quadratic KL estimate exceeds 0.01.
This is a single offline policy update, not iterative RL, self-play, or
unbiased policy evaluation. Unknown true logging propensities, confounding,
and continuation under different bots matter.

**No rank-head maximization.** Actions below 2.5% fitted behavior probability
or below one quarter of the most likely choice keep their original mass.
Only the remaining actions trade mass, and any centered logit change is
clipped to ±0.35 before normalizing within that subset. These are guardrails,
not confidence intervals or proof of support. The model's probability floor
is a proxy, not an observed count in each exact position. On the native
`bamboo-26` example at 24 discards, both specialists still choose White; red
5m is unsupported. Its optimistic observational rank forecast cannot promote
it, and neither specialist uses that rank forecast to recommend a discard.

**Try a disagreement:** enter seed `specialist-example-27`, keep **After 24**,
and switch the model selector. Both leading cuts leave two shanten. Avoid Last
ranks 9m first (16 improving copies; 21.53% policy mass); Play for First ranks
2s first (29 copies; 21.40%). Balanced chooses 9m and unweighted imitation
chooses 2s. These are close choices, not a lesson that 9m prevents fourth or
2s causes a win.

## Frozen protocol

- Only completed four-bot red-five yonma hanchan from the
  [official RiichiLab bulk archives](https://riichi.dev/games/downloads),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); see
  [attribution and transformations](NOTICE.md). No external teacher, pretrained
  weights, human game, pre-cutoff data or Heuristic output was used.
- Training: exact December 13 projection and split from [Balanced](MODEL_CARD.md);
  540 whole games with 66,015 free discard decisions and 709,407 legal
  alternatives. No game containing a reserved bot ID was fitted. IDs never
  enter a feature. Family identity is unavailable: a held-out ID is not a
  guarantee of a different implementation.
- Unseen validation: frozen December 20 partition, 256 chronological midpoints,
  stride 4, no training/calibration on any of them. 11,820 eligible games after
  screening (34 penalized and 96 disconnected excluded); all 256 passed
  RiichiEnv 0.4.12 replay checks. No action receipts, so automatic timeout
  discards/passes cannot be ruled out. The three chronological blocks in the
  holdout manifest are an artifact of the shared extractor: **all three** are
  evaluated together, with no bot-ID filtering there.
- Fixed native experiment: 32 new, logged-data-independent seed groups and
  four seat rotations per policy, against the same three deterministic Classic
  efficiency opponents. All four contenders play the same chronological series
  of walls per seed and sit in each seat; only the hero's unlocked discard
  policy differs. We use greedy top policy (stable variant order on ties), not
  sampling. All seats share native call, win, declaration and abort rules;
  the Classic four-player turn makes no self-kan. Matches can diverge after a
  changed discard. Native settlement, ending rules and opponents are **not**
  the source platform. This is a transfer check, not a claim about human
  games or RiichiLab rankings. The 95% uncertainty intervals resample whole
  paired seed groups, not individual seats, decisions or hands.

## Results

On the frozen December 20 data (30,878 decisions, 331,639 legal alternatives):

| Policy | Recorded cut agreement | Choice log loss | Top cut changed vs unweighted | Top cut changed vs Balanced |
| --- | ---: | ---: | ---: | ---: |
| Balanced | 53.37% | 1.31584 | 158 | 0 |
| Unweighted imitation | 53.42% | 1.31585 | 0 | 158 |
| Avoid Last | 53.41% | 1.31608 | 77 | 171 |
| Play for First | 53.42% | 1.31564 | 63 | 165 |

All specialist switches were among supported actions. On the 1,386 decisions
by reserved bot IDs, agreement was 55.48% for Avoid Last and 55.41% for Play
for First. Agreement measures prediction of logged choices, not their quality.
The small change in recommendations is a result, not evidence that the two
objectives are interchangeable. The learnable signal in this setup is weak.

Shared placement Brier was 0.6350 versus 0.7500 for the training-frequency
predictor, and log loss was 1.1737 versus 1.3863. The model predicted first
24.63% versus 25.02% observed; fourth 25.16% versus 25.44% observed.
This is factual forecast quality, aided by current scores. Immediate paid-ron
risk averaged 1.261% versus 0.855% observed: **still overestimated**. Net
hand-point MAE was 2,776 versus 2,787 for the constant. See
[holdout.json](pilot/specialists/holdout.json) for target-by-target losses,
reliability bins, support and provenance.

**Matched native hanchan** (128 per row; 512 total):

| Hero discard policy | Mean rank ↓ | Firsts | Fourths |
| --- | ---: | ---: | ---: |
| Balanced (frozen) | 2.375 | 35 (27.34%) | 24 (18.75%) |
| Unweighted imitation | 2.305 | 36 (28.12%) | 22 (17.19%) |
| Avoid Last | 2.313 | 37 (28.91%) | 22 (17.19%) |
| Play for First | 2.313 | 37 (28.91%) | 24 (18.75%) |

Avoid Last's fourth-rate difference versus Balanced was **−1.56 percentage
points** (paired seed-bootstrap 95% interval −3.91 to 0.00), but **zero**
versus unweighted imitation. No paired match changed fourth/not-fourth versus
imitation, so its degenerate bootstrap interval is not evidence of exact
equivalence in other games. Play for First's first-rate difference versus
Balanced was **+1.56 points** (−2.34 to +5.47); versus unweighted it was +0.78
(0.00 to +2.34). Only a few pairs changed final rank. The native sample, one
opponent policy and an observed-data behavior anchor do not establish a
specialist strength gain. See [all paired results](pilot/specialists/paired.json),
including seed groups, mean ranks and all intervals.

**Evidence from this experiment:** the results do not establish an intended specialist advantage. The subsequent integration exposes them as experimental options, not as a verified strength improvement. For an actual
strength claim, test new days with identifiable independent bot families
where possible; use a validated source-rule simulator, stronger varied
opponents, many more independent walls and a separately frozen promotion
threshold. Do not silently relax action support to manufacture larger
differences. Sanma and learned call/riichi policies remain unsupported; production policy agreement is advisory, not a validated grade of play.
