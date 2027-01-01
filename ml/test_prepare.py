"""Synthetic Balanced extraction checks. No archived records or network required."""

import unittest
from copy import deepcopy
from uuid import UUID

from prepare import PublicPrefix, extract, outcome
from test_validate import ACCEPT, CUT, DRAW, END, REACH, SOUTH, START, WEST, draw_and_discard, metadata


def item(events, scores):
    game = dict(metadata(scores), game_uuid=str(UUID(int=42)))
    return (game, events), 1  # Keep every eligible decision.


class PrepareTests(unittest.TestCase):
    def rows(self, events, scores):
        _, rows, error = extract(item(events, scores))
        self.assertIsNone(error)
        return rows

    def test_double_ron_labels_and_hidden_hand_invariance(self):
        events = START + [DRAW, REACH, CUT, SOUTH, WEST] + END
        row, = self.rows(events, [-39000, 57000, 57000, 25000])
        p = row["p"]
        self.assertEqual(p["legal"][row["index"]], 30)  # North
        self.assertEqual(row["masks"][row["index"]], 0b011)
        self.assertEqual(row["losses"], [32000, 32000, 0])
        self.assertEqual((row["net"], row["rank"], row["ready"]), (-64000, 4, 1))
        self.assertEqual((p["sticks"], p["declared"]), (0, [False] * 4))
        self.assertEqual(p["seen"][30], 1)  # Only the drawn North.
        self.assertEqual(set(p), {"seat", "dealer", "round", "scores", "honba", "sticks",
                                  "wallLeft", "hand", "indicators", "rivers", "melds",
                                  "declared", "legal", "seen"})

        # Change West's concealed wait and the future settlement, leaving East's
        # information exactly the same. Only South can now ron the discard.
        other = deepcopy(START)
        other[1]["tehais"][2][-1] = "W"
        single, = self.rows(other + [DRAW, CUT, SOUTH] + END, [-7000, 57000, 25000, 25000])
        self.assertEqual(single["p"], p)
        self.assertEqual(single["masks"][single["index"]], 0b001)
        self.assertEqual(single["losses"], [32000, 0, 0])

    def test_declined_ron_and_later_payment_are_different_targets(self):
        events = START + [DRAW, REACH, CUT, ACCEPT]
        for seat, tile in enumerate(["7s", "8s", "9m"], 1):
            events += draw_and_discard(seat, tile)
        events += [DRAW, CUT, dict(SOUTH, deltas=[-32000, 33000, 0, 0]), WEST] + END
        east, south, west, north = self.rows(events, [-40000, 58000, 57000, 25000])
        # East's first North was passed. The second, forced North has no row.
        self.assertEqual(east["masks"][east["index"]], 0b011)
        self.assertEqual(east["losses"], [0, 0, 0])
        self.assertEqual(east["net"], -65000)  # Includes the accepted deposit once.
        self.assertEqual((south["p"]["sticks"], south["p"]["scores"][0]), (1, 24000))
        self.assertEqual((south["method"], south["gain"]), (2, 33000))
        self.assertEqual((west["method"], west["gain"]), (2, 32000))
        self.assertEqual(north["net"], 0)
        # West still has temporary furiten at South's decision. South's own
        # discard then clears South's temporary furiten before West's decision.
        self.assertEqual(south["masks"][south["p"]["legal"].index(30)], 0)
        self.assertEqual(west["masks"][west["p"]["legal"].index(30)], 0b100)

    def test_red_and_plain_fives_are_separate_legal_actions(self):
        events = deepcopy(START)
        events[1]["tehais"][1][-1] = "5p"
        events += draw_and_discard(0, "5pr") + [SOUTH] + END
        row, = self.rows(events, [-7000, 57000, 25000, 25000])
        legal = row["p"]["legal"]
        self.assertEqual(legal[row["index"]], 35)
        self.assertEqual(row["p"]["seen"][13], 2)
        self.assertEqual([row["masks"][legal.index(t)] for t in (13, 35)], [1, 1])

    def test_post_pon_count_and_relative_seat_order(self):
        events = deepcopy(START)
        events[1]["tehais"][3][:3] = ["4p", "4p", "N"]
        events += draw_and_discard(0, "4p")
        events += [dict(type="pon", actor=3, target=0, pai="4p", consumed=["4p", "4p"]),
                   dict(CUT, actor=3, tsumogiri=False),
                   dict(SOUTH, target=3, deltas=[0, 32000, 0, -32000])] + END
        first, caller = self.rows(events, [25000, 57000, 25000, -7000])
        self.assertEqual(first["p"]["legal"].count(12), 1)  # Identical copies collapse.
        p = caller["p"]
        self.assertEqual((p["seat"], p["wallLeft"], p["seen"][12]), (3, 69, 3))
        self.assertEqual(p["melds"][3], [[12, 12, 12]])
        self.assertEqual(caller["masks"][caller["index"]], 0b110)
        self.assertEqual(caller["losses"], [0, 32000, 0])

    def test_added_kan_counts_only_the_fourth_tile(self):
        prefix = PublicPrefix()
        events = [START[1], dict(type="dahai", pai="5m"),
                  dict(type="pon", consumed=["5mr", "5m"]),
                  dict(type="kakan", pai="5m", consumed=["5m", "5mr", "5m"]), START[1]]
        for stop, expected in ((3, 3), (4, 4), (5, 0)):
            prefix.advance(events, stop)
            self.assertEqual(prefix.counts[4], expected)

    def test_speed_counts_only_the_next_two_own_draws(self):
        # Unit-test the horizon directly with an abbreviated event stream.
        events = [CUT]
        for _ in range(3):
            events += draw_and_discard(1, "2m") + [DRAW, CUT]
        for offset, expected in ((2, 0), (4, 1), (8, 1), (12, 0)):
            label = outcome(events, 0, {0: False, offset: True})
            self.assertEqual(label["speed"], expected)
        win = dict(type="hora", actor=0, target=0, deltas=[6000, -2000, -2000, -2000])
        y = outcome(events[:8] + [win] + END, 0, {0: False})
        self.assertEqual((y["speed"], y["method"], y["gain"], y["net"]), (1, 1, 6000, 6000))
        self.assertEqual(outcome([CUT] + END + [win], 0, {0: False})["speed"], 0)

    def test_late_failure_quarantines_even_previously_sampled_rows(self):
        _, rows, error = extract(item(START + [DRAW, CUT, SOUTH] + END, [-7100, 57100, 25000, 25000]))
        self.assertIsNone(rows)
        self.assertEqual(error, "final scores")
