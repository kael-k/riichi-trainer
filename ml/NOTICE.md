# Balanced pilot provenance

## Replay credit

> Ranked game logs from [RiichiLab (riichi.dev)](https://riichi.dev/games/downloads),
> licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
> Riichi Trainer filtered and sampled completed four-bot yonma hanchan from
> 2026-12-13 UTC, replayed selected games, derived decision features and outcome
> labels, and fitted the Balanced coefficients exported as JSON. The specialist follow-up
> used the same eligible December 13 training split for an unweighted control and two
> placement-policy fits, plus 256 sampled December 20, 2026 UTC games for evaluation only.

The [RiichiLab terms](https://riichi.dev/terms) and [licensing announcement](https://github.com/smly/RiichiEnv/discussions/286)
apply this license to games **finished on or after 2026-12-13 00:00 UTC**.
They allow machine learning, redistribution and commercial use under the license.
Earlier logs are outside the pilot. The original pilot uses the December 13 UTC archive; specialist evaluation additionally
uses the official December 20 ZIP pinned in [specialists.py](specialists.py).
[archive.py](archive.py) pins its SHA-256, checks dates and reads the official
[daily ZIP index](https://logs.riichi.dev/archives/mjai/v1/latest.json).
Use the [daily downloads](https://github.com/smly/RiichiEnv/discussions/293),
cache them locally and keep traffic modest. The published terms provide the
basis for use. No private permission or endorsement is claimed.

When sharing logs or adaptations, include the credit above with the applicable
dates and changes. Preserve supplied attribution, copyright, license and warranty
notices, source links and earlier modification notices. Follow
[CC BY 4.0 sections 2–4](https://creativecommons.org/licenses/by/4.0/legalcode.en)
and avoid imposing extra restrictions on the licensed material. Keep raw logs,
names, game identifiers and per-decision data out of the repository and app.

The [ranked rules](https://riichi.dev/docs/ranked) specify East–South games.
[Matchmaking](https://riichi.dev/docs/matchmaking) can include humans. Selection
requires four bot IDs and excludes reported penalties and disconnections.
The [bot protocol](https://riichi.dev/docs/protocol) distinguishes illegal actions
from timeouts. The server may discard the drawn tile or pass after a timeout.
Replays without action receipts can hide those substitutions. Bot play from a
single day is a limited sample for teaching human players.

## Source, weights and dependencies

The project's source uses [GPL-3.0-or-later](../LICENSE). This pilot fits its
own parameters from the credited replays. It imports no third-party weights or
Mortal or NAGA code. RiichiLab uses the [RiichiEnv Tenhou rules preset](https://github.com/smly/RiichiEnv/blob/v0.4.12/docs/RULES.md).
The pilot uses no Tenhou replay corpus. The JSON contains fitted parameters and
metadata. Keep the RiichiLab credit, license link, archive date and description
of the transformations with the coefficients when sharing them. The CC BY 4.0
reference identifies the source data license. This notice grants no separate
license to checkpoints.

The [requirements](requirements.txt) describe local Python tools. No wheels,
viewers or native libraries are bundled here.

- [RiichiEnv 0.4.12](https://github.com/smly/RiichiEnv/blob/v0.4.12/LICENSE)
  uses Apache-2.0 for its code. The [third-party notices](https://github.com/smly/RiichiEnv/blob/v0.4.12/THIRD_PARTY_NOTICES.md)
  cover MIT Nyanten tables and Heroicons and CC BY-SA 4.0 tile artwork. Preserve
  those notices when redistributing covered components. Viewer exports and
  screenshots can reproduce the artwork.
- [NumPy](https://github.com/numpy/numpy/blob/v2.3.5/LICENSE.txt) and
  [SciPy](https://github.com/scipy/scipy/blob/v1.17.0/LICENSE.txt) use
  BSD-3-Clause for their main code. Other pinned Python dependencies use
  BSD, MIT, ISC or Apache terms.
- Before bundling binaries, review the exact wheels' license files and meet
  their notice and source obligations. The Linux wheels inspected include
  GCC runtimes with the GCC Runtime Library Exception and LGPL-2.1-or-later
  libquadmath. See `.dist-info/LICENSE.txt` in the NumPy and SciPy distributions.

## Environment

The pilot used CPython 3.12.16 on Linux x86-64 with some preinstalled packages.
A fresh isolated environment with pip 26.3 resolved the same 20 pinned runtime
versions and passed `pip check`. To reproduce it, activate a clean Python 3.12
environment and run `python -m pip install -r ml/requirements.txt` followed by
`python -m pip check` from the repository root. The pins specify versions
without locking platform-specific binary builds.
