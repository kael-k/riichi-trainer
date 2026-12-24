# Heuristic in three-player games (provisional)

The three-player model uses a separate, **provisional, stated** parameter set. It is not a
measured Houou three-player model. The existing four-player measured coefficients have not
been fitted again or substituted into this domain. The intended purpose is an initial supported
analysis and policy baseline, not calibrated danger percentages or a claim about playing rank.
Public controls and replay estimates identify sanma as provisional.

## Rules versus estimates

The native scorer and round engine are the source of rules and settlement. Sanma has 27 tile
kinds, 108 physical tiles, two opponents, no chi, one red five per numbered suit that has fives
when aka is on, a 1m/9m indicator cycle, and the North extraction rule. The engine's legal
declaration threshold is three live tiles, rather than four. The app uses its existing native
replacement and payment rules; the model does not silently change them to match an imported
record. See [the Tenhou rules](https://tenhou.net/man/) and [known limits](./limits).

The three-player priors are starting assumptions over _valid wait hypotheses_, not randomly
allocated full hands. Impossible sequences, genbutsu and depleted copies use the same exact
public geometry as yonma. A wall that removes a sequence does not prove that a discard cannot
complete a pair-based wait. Conditional payout is an estimate; visible melds, bonus inventory
and extracted Norths are evidence, not a revealed concealed hand.

## Why these figures are provisional

The original human data behind the yonma model is four-player only. The 2019 book
_データで勝つ三人麻雀_ by みーにん is based on three-player replays; its editor's
[public excerpt about one-chance safety](https://note.com/fukuchimakoto/n/ne7bcadc8c07c)
shows why suji and kabe still matter but are not guaranteed safety, and why the same numeric
weights should not be assumed in both games. The [author's description](https://note.com/meaningless777/n/nce78dd25b472)
explains that the analysis is concentrated on near-tenpai and ready positions.
No paywalled tables, full priors, or reported sample counts for our parameter bins were
available; the excerpt is qualitative evidence, not a fitted estimate for this implementation.

[Meowjong](https://www.repository.cam.ac.uk/items/50267986-1594-4ef6-b662-c9462338b02d)
demonstrates using separately collected human sanma data. Its reported data is not a set of
directly reusable probability/cost weights. Tenhou's [log-use notice](https://tenhou.net/man/)
restricts applying its replays to services that do not require play on Tenhou and asks
users of logs for general mahjong purposes to contact the operator. No new Tenhou logs,
third-party derivatives of those logs or paywalled tables were ingested for this draft.
License/permission and actual opportunity-level calibration remain prerequisites for calling
the priors measured.

The stated assumptions should be assessed separately from existing four-player measured
estimates. Synthetic boards can verify exact geometry, payments, conservation, legal decision
boundaries and stability. Seeded matches can verify legal/deterministic behavior; neither
can establish that these probabilities match human play.

## Parameters and known omissions

The parameter source is `src/core/sanmaPrior.ts`, which labels each quantity as stated.
Its separate riichi and open distributions give class masses to ryanmen, sanmenchan,
kanchan, penchan, tanki (including seven-pairs tanki) and pairs; each is divided by its
valid sanma hypothesis count. The riichi kokushi mass is a separate stated hypothesis;
single-wait kokushi and arbitrary complex waits remain outside this enumeration.
The open readiness anchors are a preliminary progression curve for multiple calls, not
evidence of a particular hidden hand or confirmed yaku.

There are two payout paths. The playing policy's **threat-average reference** uses stated 30-fu scenarios, visible dora and kita, and assumptions about unseen dora, red and ura. That reference is not recalculated as a literal score for each candidate tile. The **discard inspector** separately tests candidate-conditioned completions with the native scorer, including the actual red/plain winning tile, known nuki and the sanma dora cycle. It can use a labeled threat-average fallback or leave the estimate unavailable; the two prices are never added. See [candidate-specific defense](./discard-analysis.md#candidate-specific-defense).

Four fixed melds still do not guarantee a legal ron: the winning singleton must be physically possible, there must be yaku, and furiten still applies. An unrecognized open threat or silent closed hand may remain unpriced. Neither scoring a constructed hand exactly nor refining a threat-average price constitutes human calibration.

The folded result combines modeled opponent tsumo exposure and a noten scenario
in the native 2,000-point sanma draw pool. It is independent of the immediate deal-in
terms. The placement approximation is a zero-mean independent-round transfer model,
not a measured rank-specific swing. The riichi/dama opportunity proxy uses two opponents
and a separately stated release assumption; it is not a forecast of other players'
draws or discards. Specialized yonma overlays (including the unseen bonus payout
fit, quiet-board call scheduling, and ready-winless search preference) remain scoped
to their tested domains. The existing kita/kan replacement proxy still does not
simulate the dead-wall replacement draw and future interruption hazards.
