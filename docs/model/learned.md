# Learned discard pilots

Balanced, Avoid Last and Play for First are experimental models for four-player East–South games with red fives. Balanced is the default selection on new installations. Classic and Heuristic remain selectable, and their algorithms and the deterministic game/scoring rules are unchanged. These small learned policies are not proven stronger than the existing models.

## Where to select a model

| Surface                     | What the selection controls                                                                                                                                                                   | Fallback                                                                                                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Match setup and seat menu   | Free discard recommendation followed by the bot; exact plain/red tile variant. The policy (not the estimated rank utility) determines the cut.                                                | Classic for non-discard decisions, locked discards and rules outside East/South red-five yonma hanchan without kiriage; rules for calls, declarations and wins remain authoritative. |
| Match log and replay review | Learned choice distribution and shared public outcome estimates; selected independently of the playing bot. Hidden live hands are not priced; an actor whose hand is visible can be reviewed. | Heuristic review where learned evidence is unavailable; no fabricated call or declaration forecasts.                                                                                 |
| Efficiency table            | Learned advisory choice agreement, or explicit speed/offense/push objective plus distinct advisory policy.                                                                                    | Classic for unsupported advisory positions; explicit speed/EV goals use Heuristic.                                                                                                   |
| Efficiency solo             | Separate saved selection; one-player practice has no learned full-table state.                                                                                                                | Classic tile efficiency, or existing explicit Heuristic speed/offensive goals.                                                                                                       |
| Folding                     | Joint immediate deal-in risk and expected loss against declared riichi; default loss. All three learned models share these outcome heads.                                                     | Heuristic on unsupported positions and for the whole-hand fold EV goal; Classic for ordinal tier grading.                                                                            |
| Scoring                     | Changes the simulated situation generator, never correct han/fu/points or exact legality.                                                                                                     | Classic where learned rule conditions are not met; bounded constructive fallback if a simulated winning hand cannot be found.                                                        |

Efficiency and Folding are drills, not full matches. Their compatible public positions may be used as explicitly hypothetical source-rule references; their scores, locked turns and round endings are not predictions from those models. The speed estimate covers two own draws; net hand points and ranking forecasts are observational rather than counterfactual.
Shanten and waits exercises have deterministic answers and no model selector.

The Match seat default is Balanced, except the reader's manual seat. The selected policy does not replace Classic decisions for calls, riichi, legal wins, kans or abortive draws: #98's native trial used these same Classic decisions. A controlled comparison using other non-discard policies (e.g. Heuristic for all contenders) measures a different player configuration. Match links preserve recorded actions and explicitly selected bot policies for continuation; legacy links replay recorded actions independently of the model. Existing stored trainer preferences retain their previous explicit modes; a setting section that has never selected a model uses Balanced. Where legacy storage did not distinguish an intentional value from a former default, stored legacy modes are preserved.

The bundled model coefficients are local and work without a training server. Source: [RiichiLab](https://riichi.dev/games/downloads), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); see the [attribution and modification history](https://github.com/kael-k/riichi-trainer/blob/main/ml/NOTICE.md).

## What is learned

The [Heuristic](./heuristic.md) combines deterministic hand analysis, solo
progression, manually designed threat and value estimates, historical priors
and decision rules. Some inputs have been fitted or calibrated. Agreement
checks against another engine and paired games evaluate decisions. They do
not automatically train a policy. In particular, [solo completion](./win-probability.md)
doesn't include another player ending the hand.

Balanced keeps legal actions, shanten, ukeire and the native game rules
deterministic. The **policy** learns how to choose among the available discards.
The **outcome models** learn separate estimates for each candidate. Both are
small, regularized linear models fitted from scratch on bot play. No existing
Heuristic predictions, historical weight tables or third-party model outputs
supply their labels.

[RiichiLab](https://riichi.dev/games/downloads) published the source games under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We filtered and
sampled completed four-bot matches from December 13, 2026 UTC, replayed them,
derived features and outcome labels and trained the pilot. The
[operator's announcement](https://github.com/smly/RiichiEnv/discussions/286)
dates the cutoff by finish time. The archive contains native MJAI. No
Tenhou records or JSON6 conversion are needed.

## Reading one decision

Use the local preview with seed `bamboo-26` and 24 table discards. South has
called a pon and West has declared riichi. Two plain 5m tiles are one discard
choice. The red 5m is a separate choice. The blank white dragon is 5z.

| Quantity              | What the estimate describes                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shanten and ukeire    | Exact hand distance and remaining visible-count-adjusted improving copies after this discard. An unseen copy might be in another hand.                                            |
| Policy                | Share of the fitted choice distribution over legal variants. This is the default sort. A high share conveys neither certainty of winning nor confidence that this move is best.   |
| Ready in 2            | Structural tenpai immediately after the cut, a later tenpai discard or a win before the third following own draw or hand end. Calls can intervene and replacement draws count.    |
| Hand win              | Own tsumo or ron by the end of this hand under observed continuation play. Gain is the conditional positive settlement including awarded deposits and honba.                      |
| Can ron               | At least one opponent would be legally able to claim the discard right now. Each opponent also has a marginal probability.                                                        |
| Deal-in and loss      | Probability of actually paying on this discard and the amount conditional on payment. The table amount includes all winners. A dash indicates no conditional estimate.            |
| Net points            | Estimated change from this decision to hand settlement, including future declaration costs, draws, later losses and payouts. Match-end stick disposition is outside this horizon. |
| Placement and utility | Estimated probabilities of finishing first through fourth in the hanchan. Balanced uses their negative expected rank. Higher is better.                                           |

The output has no supported opponent-tenpai probability, per-action confidence
interval or causal value of a different continuation. A ready hand can lack a
yaku. A discard can be genbutsu to one seat and dangerous to another. Red and
plain variants share immediate ron eligibility. Their payouts and the value
left in the hand can differ.

## Which alternatives have evidence?

The learner sees only the acting hand and public table. During preparation
a rules engine with access to the recorded private hands tries every legal
discard in a separate copy of the state. It checks which of the three opponents
could ron. A previous pass can make a seemingly valid wait temporarily
furiten. This oracle supplies training targets only. It supplies no outcome
after the hypothetical discard.

There are eight possible sets of eligible opponents. The learned model rules
out each seat's own discarded kinds and predicts a distribution over the
remaining sets. A second table estimates the set that actually collects,
allowing passes, double ron and a triple-claim abort under the source rules.
The bot logs give actual payments **only on chosen discards**. The rare joint
cases need substantial smoothing. Per-seat risks can overlap.

To see why the distinction matters, let `p` be the probability of any immediate
payment and `L` its conditional total cost. Then

- Hand win probability is `(1 − p) × P(win | no immediate payment)`.
- Immediate expected cost is `p × L`, also the sum of each seat's payment
  probability times its conditional amount.
- Net points are `(1 − p) × E(net | no immediate payment) − p × L`.

The surviving branch already includes wins. Adding gross win points again
would count them twice. Placement comes from a separate distribution. No
single choice score is converted into a win probability.

Players choose discards strategically. For example, opponents may see a
dangerous tile mainly when the discarder has a strong reason to push. The
observed continuation after that tile can therefore look better than the
consequence of forcing it into a weaker hand. The pilot has neither recorded
action propensities nor paired outcome labels for unchosen discards. It
cannot identify the change in win rate or points caused by switching moves.

## Three objectives

| Objective      | Utility shown for a discard        | Training emphasis                       | Status       |
| -------------- | ---------------------------------- | --------------------------------------- | ------------ |
| Balanced       | Negative mean finish               | Gradual preference from fourth to first | Experimental |
| Avoid Last     | One minus fourth-place probability | Any non-last finish                     | Experimental |
| Play for First | First-place probability            | Winning the match                       | Experimental |

Balanced learns an outcome-weighted imitation policy. The other two start from the same
unweighted imitation control and each learns its own change to the odds of supported discards:
one rewards a non-fourth finish, the other a first. Fitting accounts for how likely the result
already was given the public position. This still cannot tell whether a recorded discard
caused that result. A rare discard is not promoted just because the placement forecast likes it.

In Match review or the local **/ml/** preview the model selector changes the **Policy** column and the objective
in the detail pane. The score distribution, mean rank, offense and defense forecasts are held
fixed when switching policies. Those estimates describe play in the logs, not continuation
under a newly fitted specialist. Rank and net points can disagree with the policy.
See the [specialist evaluation](https://github.com/kael-k/riichi-trainer/blob/main/ml/SPECIALISTS.md)
for unseen-day results and paired native matches.

Before treating policy agreement as proof of good play, test more dates and opponent families, calibrate on
separate games, assess rare threats and compare matched games with rotated
seats and identical walls. Improvement in actual source-game placement remains unverified; a rule-matched simulator is the next gate. Sanma needs separate replay validation, encodings, payouts,
three-rank targets, training and evaluation.

See the [reproduction guide](https://github.com/kael-k/riichi-trainer/tree/main/ml)
and [model card](https://github.com/kael-k/riichi-trainer/blob/main/ml/MODEL_CARD.md)
for measurements, limitations and commands.
