# Riichi Trainer

Mobile-first riichi mahjong trainer: efficiency, shanten, scoring and defensive folding drills, full-match play — with reproducible, shareable training situations.

## Why

[Euophrys/Riichi-Trainer](https://github.com/Euophrys/Riichi-Trainer) is a good existing tool but unmaintained, and has concrete gaps this project targets:

1. Not responsive
2. Clunky settings UI
3. Efficiency trainer can load a hand but not the wall, so specific situations aren't reproducible
4. Ukeire is shown as a number, not as the actual improving tiles
5. Shanten trainer's number input doesn't submit on Enter
6. Shanten trainer timer starts on first guess instead of on reveal
7. No integrated scoring trainer (cf. [scoringtrainer.konbamwa.net](https://scoringtrainer.konbamwa.net/))

## Modes

| Route              | Drill                                                                                  |
| ------------------ | -------------------------------------------------------------------------------------- |
| `/shanten`         | Guess the shanten count of a dealt hand, timed, as a continuous stream                 |
| `/efficiency-solo` | One seat; classic shanten/ukeire by default, optional speed or offensive points        |
| `/efficiency`      | Read a full table; same classic default, optional speed, offensive points or push EV   |
| `/folding`         | Defend against riichi; classic safety tiers by default, optional risk, loss or fold EV |
| `/scoring`         | A finished hand: guess han, fu and points                                              |
| `/match`           | Play east-only or hanchan; eligible decisions have post-discard review but no grade    |

**[Read a discard comparison](https://riichi-trainer.kael-k.io/docs/model/compare-discards.html)** explains the per-tile evidence in all four modes. Heuristic is the only public quantitative model. Yonma uses historical aggregates plus stated assumptions; sanma's estimates are provisional. Classic grading does not require switching models.

## Stack

React 19 + TypeScript + Vite, react-router, zustand (persisted settings), Tailwind 4, Vitest. Mahjong engine (`src/core/`) is pure TypeScript with no dependencies. Tiles render from a build-time SVG sprite generated from [FluffyStuff/riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles) (CC0). Installable PWA with offline support. Pushes to `main` deploy to GitHub Pages via `.github/workflows/ci.yml`.

## Development

Requires Node 26 (pinned via `.nvmrc`).

```sh
npm install
npm run dev       # dev server
npm test          # engine + component tests
npm run lint      # oxlint
npm run build     # typecheck + production build
npm run tiles     # regenerate the tile sprite from source SVGs
npm run docs:dev  # the documentation site
```

How the models work — danger tiers, win probability, push/fold — and how the code is laid out: [riichi-trainer.kael-k.io/docs](https://riichi-trainer.kael-k.io/docs/).
