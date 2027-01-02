"""Validate a complete RiichiLab four-bot hanchan before using any of its rows."""

from collections import Counter
from datetime import datetime, timezone
from itertools import chain

from riichienv import ActionType, GameRule, HandEvaluator, MeldType, RiichiEnv
from riichienv.convert import mjai_to_tid, tid_to_mjai

CUTOFF = datetime(2026, 12, 13, tzinfo=timezone.utc)
STOCK = Counter(tid_to_mjai(t) for t in range(136))
CALLS = {"chi": 2, "pon": 2, "daiminkan": 3, "kakan": 3, "ankan": 4}
ABORTS = {"kyushu_kyuhai", "sufuurenta", "suucha_riichi", "sanchaho", "suukansanra", "suukansansen"}
RESPONSES = {"tsumo", "chi", "pon", "daiminkan", "ryukyoku"}
FOLLOW = {
    "start_game": {"start_kyoku"},
    "start_kyoku": {"tsumo"},
    "tsumo": {"dahai", "reach", "hora", "ryukyoku", "ankan", "kakan", "dora"},
    "dahai": RESPONSES | {"reach_accepted", "hora"},
    "reach": {"dahai"},
    "reach_accepted": RESPONSES,
    "pon": {"dahai"},
    "chi": {"dahai"},
    "daiminkan": {"tsumo"},
    "kakan": {"tsumo", "hora", "dora", "ryukyoku"},
    "ankan": {"dora"},
    "dora": {"dora", "tsumo", "dahai"},
    "hora": {"hora", "end_kyoku"},
    "ryukyoku": {"end_kyoku"},
    "end_kyoku": {"start_kyoku", "end_game"},
    "end_game": set(),
}


def check(ok, message):
    if not ok:
        raise ValueError(message)


def seats(game):
    players = sorted(game["players"], key=lambda p: p["seat"])
    check(game["player_count"] == 4 and [p["seat"] for p in players] == list(range(4)), "not yonma")
    check(datetime.fromisoformat(game["played_at"]) >= CUTOFF, "before archive cutoff")
    for p in players:
        check(type(p["bot_id"]) is int and p["bot_id"] > 0
              and p["is_disconnected"] is False and p["is_penalized"] is False, "ineligible bot")
    return players


def draw_repeats(e, env, draws):
    reason, delta = e["reason"], e["deltas"]
    if reason in ABORTS:
        check(delta == [0] * 4, "abort settlement")
        if reason == "sanchaho":
            check(sum(any(a.action_type == ActionType.RON for a in o.legal_actions())
                      for o in env.get_observations().values()) == 3, "triple ron")
        elif reason == "suucha_riichi":
            check(all(env.riichi_declared), "four riichi")
        elif reason == "sufuurenta":
            rivers = env.discards
            check(all(len(r) == 1 for r in rivers) and len({r[0] for r in rivers}) == 1
                  and 27 <= rivers[0][0] // 4 <= 30 and not any(env.melds), "four winds")
        elif reason == "kyushu_kyuhai":
            check(env.drawn_tile is not None, "nine terminals")
        else:
            check(len(env.dora_indicators) == 5, "four kans")
        return True
    check(reason in {"exhaustive_draw", "nagashimangan"} and draws == 70, "invalid draw")
    ready = [HandEvaluator(h, m).is_tenpai() for h, m in zip(env.hands, env.melds)]
    if reason == "exhaustive_draw":
        n = sum(ready)
        expected = [3000 // n if r else -3000 // (4 - n) for r in ready] if 0 < n < 4 else [0] * 4
        check(delta == expected, "noten settlement")
    return ready[env.oya]


def next_hand(env, hand, honba, repeat, draw, abort):
    scores = env.scores()
    if min(scores) < 0:
        return None
    if hand >= 7 and not abort:
        leader = scores.index(max(scores))
        if max(scores) >= 30000 and (not repeat or leader == env.oya):
            return None
        if hand == 11 and not repeat:
            return None
    return hand + int(not repeat), honba + 1 if repeat or draw else 0


def validate(game: dict, events: list[dict], on_discard=None) -> None:
    """Call on_discard(dahai_index, env) before an unlocked discard or its reach.

    The environment is fully informed. Use a masked observation for features and
    retain callback results only after the entire game validates successfully.
    """
    try:
        players = seats(game)
        check(events[0]["type"] == "start_game" and events[-1]["type"] == "end_game",
              "incomplete game")
        if "game_uuid" in events[0]:
            check(events[0]["game_uuid"] == game["game_uuid"], "game mismatch")
        _replay(players, events, on_discard)
    except (KeyError, IndexError, TypeError, OverflowError, AttributeError) as exc:
        raise ValueError("malformed game or MJAI event") from exc


def _replay(players, events, on_discard):
    # Cloning the entire event history for every alternative discard is expensive.
    # The callback reads observations and maintains any public history separately.
    env = RiichiEnv("4p-red-half", rule=GameRule.default_tenhou(),
                    validate_actions=True, skip_mjai_logging=True)
    expected = (0, 0)
    pending = None
    previous = None
    for i, e in enumerate(events):
        t = e["type"]
        if previous is not None:
            check(t in FOLLOW[previous], "event order")
        for key in ("actor", "target", "oya"):
            if key in e:
                check(type(e[key]) is int and 0 <= e[key] < 4, "invalid seat")
        actor = e.get("actor")
        if "pai" in e:
            check(e["pai"] in STOCK, "invalid tile")
        if t == "start_kyoku":
            dealer, honba = e["oya"], e["honba"]
            hand = 4 * ("E", "S", "W").index(e["bakaze"]) + dealer
            check(expected == (hand, honba) and e["kyoku"] == dealer + 1, "hand progression")
            check(e["scores"] == env.scores() and e["kyotaku"] == env.riichi_sticks,
                  "score or deposit discontinuity")
            check(len(e["tehais"]) == 4 and all(len(h) == 13 for h in e["tehais"]), "bad hands")
            stock = STOCK.copy()
            stock.subtract(chain.from_iterable(e["tehais"]))
            stock[e["dora_marker"]] -= 1
            check(min(stock.values()) >= 0, "invalid deal")
            to_draw, draws, kans, ura = dealer, 0, 0, []
            winners = []
            abort = draw = False
        elif t in ("tsumo", "dora"):
            tile = e["pai" if t == "tsumo" else "dora_marker"]
            stock[tile] -= 1
            check(stock[tile] >= 0, "impossible tile")
            if t == "tsumo":
                draws += 1
                check(draws <= 70 and actor == to_draw, "draw order")
            else:
                check(len(env.dora_indicators) <= kans, "unexpected dora")
        elif t in CALLS:
            check(len(e["consumed"]) == CALLS[t] and all(p in STOCK for p in e["consumed"]),
                  "bad meld")
            if t == "kakan":
                # apply_event checks the added tile but ignores the logged pon.
                check(any(sorted(tid_to_mjai(x) for x in meld.tiles) == sorted(e["consumed"])
                          and meld.tiles[0] // 4 == mjai_to_tid(e["pai"]) // 4
                          for meld in env.melds[actor] if meld.meld_type == MeldType.Pon),
                      "missing original pon")
            if t in {"daiminkan", "ankan", "kakan"}:
                kans += 1
                check(kans <= 4, "too many kans")
                to_draw = actor
        elif t == "reach":
            check(events[i + 1]["type"] == "dahai" and events[i + 1]["actor"] == actor,
                  "missing declaration discard")
            pending = actor
            if on_discard:
                on_discard(i + 1, env)
        elif t == "dahai":
            check(len(env.dora_indicators) == 1 + kans, "missing kan dora")
            drawn = env.drawn_tile
            same = drawn is not None and tid_to_mjai(drawn) == e["pai"]
            if e["tsumogiri"]:
                check(same, "wrong tsumogiri")
            else:
                check(not env.riichi_declared[actor] and (not same or env.hands[actor].count(drawn) > 1),
                      "wrong tedashi")
            to_draw = (actor + 1) % 4
            if pending is not None:
                after = events[i + 1]
                check(after["type"] in {"reach_accepted", "hora"} or after.get("reason") == "sanchaho",
                      "missing reach acceptance")
            elif on_discard and not env.riichi_declared[actor]:
                on_discard(i, env)
        elif t == "reach_accepted":
            check(pending is not None and pending == actor, "unmatched reach acceptance")
            pending = None
        elif t in ("hora", "ryukyoku"):
            d = e["deltas"]
            check(len(d) == 4 and all(type(v) is int and v % 100 == 0 for v in d)
                  and sum(d) == (1000 * env.riichi_sticks if t == "hora" else 0),
                  "invalid settlement")
            if "scores" in e:
                check(e["scores"] == [s + v for s, v in zip(env.scores(), d)],
                      "conflicting terminal scores")
            pending = None  # A win on the declaration tile cancels the deposit.
            if t == "hora":
                target = e["target"]
                check(e.get("tsumo", actor == target) is (actor == target), "win type")
                check(actor not in winners and len(winners) < 2 and d[actor] > 0
                      and all(v <= 0 for seat, v in enumerate(d) if seat != actor)
                      and (actor == target or d[target] < 0), "invalid winner")
                if winners:
                    check(target == events[i - 1]["target"] and
                          (actor - target) % 4 > (winners[0] - target) % 4, "ron order")
                winners.append(actor)
                repeat = dealer in winners
                markers = e["ura_markers"]
                check(len(markers) == (len(env.dora_indicators) if env.riichi_declared[actor] else 0),
                      "ura count")
                if markers and not ura:
                    ura = markers
                    stock.subtract(ura)
                    check(min(stock.values()) >= 0, "impossible ura")
                check(not markers or markers == ura, "inconsistent ura")
            else:
                draw, abort = True, e["reason"] in ABORTS
                repeat = draw_repeats(e, env, draws)
        elif t == "end_kyoku":
            expected = next_hand(env, hand, honba, repeat, draw, abort)
        elif t == "end_game":
            check(expected is None, "premature end")
        env.apply_event(e)
        if env.last_error is not None:
            raise ValueError(f"illegal {t} at event {i}")
        previous = t

    scores = env.scores()
    scores[scores.index(max(scores))] += 1000 * env.riichi_sticks
    check(sum(scores) == 100000 and scores == [p["score"] for p in players], "final scores")
    check(env.ranks() == [p["rank"] for p in players], "final ranks")
