# Riichi Trainer

Which discard keeps your hand moving? Which is least likely to deal in? Which costs the fewest
points if you repeat this decision? These questions can have different answers. The trainer defaults to the experimental learned **Balanced** model on new
installations. **Avoid Last** and **Play for First** are distinct experimental policies. They
support free discard decisions in four-player red-five hanchan. **Heuristic** and **Classic**
remain available, including sanma. See [model selection and explicit fallbacks](./model/learned.md)
for unsupported rules and exact scoring drills.

**[Start here: read a discard comparison](./model/compare-discards.md).** After a decision, compare
every legal tile from the hand you actually held. Learn what the columns mean, why the best tile
depends on the objective, and why an unavailable estimate is not a safe discard.

## Follow the question

- **Why do I see some winning hands more often in scoring practice?** The [scoring question mix](./dev/architecture.md#which-scoring-questions-get-shown) explains how the trainer keeps ordinary hands while finding less familiar yaku and fu calculations.
- **Why is this tile dangerous?** [Danger and conditional loss](./model/danger.md) separates a suji
  or wall argument from a modeled ron probability, and probability from the points you could pay.
- **Which tile helps my hand?** [The solo projection](./model/win-probability.md) explains improving
  copies, modeled self-draws, conditional hand value and offensive expected points.
- **Why did the bot push or fold?** [Whole-hand policy](./model/push-fold.md) explains the playing
  shortlist, future danger, points and placement. A post-discard comparison is evidence, not a
  reproduction of the bot's decision.
- **What is the evidence?** See [the yonma data and its limits](./model/heuristic.md), the
  [provisional sanma assumptions](./model/sanma-draft.md), and
  [what the trainer cannot infer](./model/limits.md).
- **Building or investigating the trainer?** Read the [architecture](./dev/architecture.md), the
  [decision to retire Statistical](./model/consolidation.md), and the
  [candidate evidence contract](./model/discard-analysis.md). [Research notes](./model/research.md)
  record what specific experiments established, including changes that did not ship.

## Four different kinds of evidence

The acting seat's hand and publicly visible tiles are the starting point. **Rule facts** include the
legal discards and whether an opponent's own river makes a tile genbutsu. **Calculations under
assumptions** include drawing uniformly from unaccounted copies in a solo projection. **Historical
measurements** describe a particular four-player population; applying them to this board still
requires a model. **Stated assumptions** include how an open hand is read and the provisional sanma
priors. An answer which cannot be supported is **unavailable**.

The docs site is English only. The [app](https://riichi-trainer.kael-k.io/) has its own trainer
intros and glossary in four languages. For the rules of the game, see
[Riichi Wiki](https://riichi.wiki/).
