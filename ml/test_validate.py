"""Synthetic hands and a deterministic local simulation. No archive required."""

import unittest
from copy import deepcopy

from riichienv import ActionType, GameRule, RiichiEnv

if __package__:
    from .validate import validate
else:
    from validate import validate


def metadata(scores):
    order = sorted(range(4), key=lambda i: -scores[i])
    return dict(
        played_at="2026-12-13T00:00:00Z", player_count=4,
        players=[dict(seat=i, score=s, rank=1 + order.index(i), bot_id=i + 1,
                      is_disconnected=False, is_penalized=False)
                 for i, s in enumerate(scores)],
    )


def draw_and_discard(seat, tile):
    return [dict(type="tsumo", actor=seat, pai=tile),
            dict(type="dahai", actor=seat, pai=tile, tsumogiri=True)]


# East is tenpai. South and West can each ron North for a yakuman, which
# bankrupts East and ends the hanchan after this one hand.
START = [
    dict(type="start_game"),
    dict(type="start_kyoku", bakaze="E", kyoku=1, honba=0, kyotaku=0, oya=0,
         scores=[25000] * 4, dora_marker="4s", tehais=[
             "1p 2p 3p 4p 5p 6p 7p 8p 9p 7m 8m 9m E".split(),
             "P P P F F F C C C 1m 2m 3m N".split(),
             "1s 1s 1s 2s 2s 2s 3s 3s 3s 9s 9s 9s N".split(),
             "2m 3m 4m 5mr 5m 6m 7m 8m 9m 1p 2p 3p S".split(),
         ]),
]
DRAW, CUT = draw_and_discard(0, "N")
REACH = dict(type="reach", actor=0)
ACCEPT = dict(type="reach_accepted", actor=0)
SOUTH = dict(type="hora", actor=1, target=0, deltas=[-32000, 32000, 0, 0], ura_markers=[])
WEST = dict(type="hora", actor=2, target=0, deltas=[-32000, 0, 32000, 0], ura_markers=[])
END = [dict(type="end_kyoku"), dict(type="end_game")]


class ValidateTests(unittest.TestCase):
    def test_double_ron_cancels_unaccepted_declaration(self):
        seen = []

        def capture(i, env):
            seen.append(i)
            obs = env.get_observation(0)
            self.assertFalse(any(env.riichi_stage))
            self.assertEqual(obs.hands[1:], [[], [], []])
            self.assertIn(ActionType.RIICHI, [a.action_type for a in obs.legal_actions()])
            branch = env.clone()
            branch.apply_event(CUT)
            self.assertEqual(branch.active_players, [1, 2])

        events = START + [DRAW, REACH, CUT, SOUTH, WEST] + END
        validate(metadata([-39000, 57000, 57000, 25000]), events, capture)
        self.assertEqual(seen, [4])

    def test_accepted_deposit_to_first_winner_and_locked_discard_skipped(self):
        events = START + [DRAW, REACH, CUT, ACCEPT]
        for seat, tile in enumerate(["7s", "8s", "9m"], 1):
            events += draw_and_discard(seat, tile)
        events += [DRAW, CUT, dict(SOUTH, deltas=[-32000, 33000, 0, 0]), WEST] + END
        seen = []
        validate(metadata([-40000, 58000, 57000, 25000]), events, lambda i, env: seen.append(i))
        self.assertEqual(seen, [4, 7, 9, 11])

    def test_triple_ron_aborts_and_repeats_without_deposit(self):
        start = deepcopy(START)
        start[1]["tehais"][3] = "2m 3m 4m 5mr 6m 7m 7m 8m 9m 2m 3m 4m N".split()
        abort = dict(type="ryukyoku", reason="sanchaho", deltas=[0] * 4)
        second = [dict(START[1], honba=1), DRAW, CUT, dict(SOUTH, deltas=[-32300, 32300, 0, 0])]
        events = start + [DRAW, REACH, CUT, abort, END[0]] + second + END
        game = metadata([-7300, 57300, 25000, 25000])
        validate(game, events)
        with self.assertRaisesRegex(ValueError, "triple ron"):
            validate(game, START + events[2:])  # Only two legal winners.

    def test_declined_ron_is_temporary_furiten(self):
        # West passed on East's North. South then discards another North.
        events = START + [DRAW, CUT] + draw_and_discard(1, "N")
        events += [dict(WEST, target=1, deltas=[0, -32000, 32000, 0])] + END
        with self.assertRaisesRegex(ValueError, "illegal hora"):
            validate(metadata([25000, -7000, 57000, 25000]), events)

    def test_reject_corruption(self):
        game = metadata([-7000, 57000, 25000, 25000])
        for sequence in (
            [DRAW, CUT, SOUTH, SOUTH], [DRAW, CUT, ACCEPT, SOUTH],
            [DRAW, REACH, CUT, ACCEPT, SOUTH], [DRAW, CUT, dict(SOUTH, target=3)],
            [DRAW, CUT, dict(SOUTH, deltas=[-32000, 33000, 0, 0])],
            [DRAW, CUT, dict(SOUTH, tsumo=True)], [DRAW, CUT, dict(SOUTH, scores=[25000] * 4)],
            [DRAW, dict(CUT, pai="5mr"), SOUTH], [DRAW, dict(CUT, tsumogiri=False), SOUTH],
            [dict(DRAW, actor=2), CUT, SOUTH], [dict(DRAW, pai="5mr"), CUT, SOUTH],
            [DRAW, CUT], [DRAW, CUT, dict(type="ryukyoku", reason="exhaustive_draw", deltas=[0] * 4)],
        ):
            with self.subTest(sequence=sequence), self.assertRaises(ValueError):
                validate(game, START + sequence + END)

    def test_final_scores_rank_and_scope(self):
        events = START + [DRAW, CUT, SOUTH] + END
        game = metadata([-7000, 57000, 25000, 25000])
        validate(game, events)
        for key, value in (("rank", 1), ("score", 7000), ("bot_id", 0), ("is_penalized", True)):
            bad = deepcopy(game)
            bad["players"][0][key] = value
            with self.assertRaises(ValueError):
                validate(bad, events)
        with self.assertRaises(ValueError):
            validate(dict(game, played_at="2026-12-12T23:59:59Z"), events)

    def test_round_continuity_and_match_end(self):
        env = RiichiEnv("4p-red-half", seed=42, rule=GameRule.default_tenhou())
        obs = env.reset()
        while not env.done():
            actions = {}
            for seat, view in obs.items():
                legal = view.legal_actions()
                priority = (ActionType.TSUMO, ActionType.RON, ActionType.KAKAN, ActionType.ANKAN,
                            ActionType.PON, ActionType.DAIMINKAN, ActionType.CHI, ActionType.PASS)
                actions[seat] = next((a for kind in priority for a in legal if a.action_type == kind),
                                     legal[0])
            obs = env.step(actions)
            self.assertIsNone(env.last_error)
        game, events = metadata(env.scores()), env.mjai_log
        validate(game, events)
        broken = deepcopy(events)
        kakan = next(e for e in broken if e["type"] == "kakan")
        kakan["consumed"] = ["C", "C", "C"]
        with self.assertRaisesRegex(ValueError, "missing original pon"):
            validate(game, broken)
        second = next(i for i, e in enumerate(events) if i > 1 and e["type"] == "start_kyoku")
        with self.assertRaisesRegex(ValueError, "premature end"):
            validate(game, events[:second] + END[1:])
        events[second]["scores"][0] += 1000
        with self.assertRaisesRegex(ValueError, "discontinuity"):
            validate(game, events)
