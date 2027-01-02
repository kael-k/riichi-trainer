"""Extract public decisions and separate targets from the audited offline cache."""

import argparse
import hashlib
import json
import random
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from itertools import batched
from pathlib import Path

from riichienv import ActionType, calculate_shanten
from riichienv.convert import tid_to_mjai

from archive import CREDIT, FIRST_DAY, iter_games
from validate import validate


def variant(t):
    return 34 + (t - 16) // 36 if t in (16, 52, 88) else t // 4


TILES = {tid_to_mjai(t): variant(t) for t in range(136)}
NAMES = {v: k for k, v in TILES.items()}
KINDS = {tid_to_mjai(t): t // 4 for t in range(136)}


class PublicPrefix:
    """Count the public physical tiles once, even after a call or added kan."""

    def __init__(self):
        self.cursor = 0

    def advance(self, events, stop):
        for e in events[self.cursor:stop]:
            t = e["type"]
            if t == "start_kyoku":
                self.left = 70
                self.counts = [0] * 34
            elif t == "tsumo":
                self.left -= 1
            elif t in ("dahai", "kakan"):
                self.counts[KINDS[e["pai"]]] += 1
            elif t in ("chi", "pon", "daiminkan", "ankan"):
                for tile in e["consumed"]:
                    self.counts[KINDS[tile]] += 1
        self.cursor = stop

    def position(self, obs):
        seen = self.counts.copy()
        for t in obs.hand + obs.dora_indicators:
            seen[t // 4] += 1
        if max(seen) > 4:
            raise ValueError("public tile accounting")
        legal = sorted({variant(a.tile) for a in obs.legal_actions()
                        if a.action_type == ActionType.DISCARD})
        return dict(seat=obs.player_id, dealer=obs.oya, round=obs.round_wind * 4 + obs.kyoku_index,
                    scores=obs.scores, honba=obs.honba, sticks=obs.riichi_sticks,
                    wallLeft=self.left, hand=list(map(variant, obs.hand)),
                    indicators=list(map(variant, obs.dora_indicators)),
                    rivers=[list(map(variant, river)) for river in obs.discards],
                    melds=[[list(map(variant, m.tiles)) for m in seat] for seat in obs.melds],
                    declared=obs.riichi_declared, legal=legal, seen=seen)


def eligibility(env, obs, tile):
    """Privileged target only. No payment or future outcome is imputed."""
    branch = env.clone()
    seat = obs.player_id
    drawn = (obs.drawn_tile is not None and variant(obs.drawn_tile) == tile
             and not obs.forced_tedashi)
    branch.apply_event(dict(type="dahai", actor=seat, pai=NAMES[tile], tsumogiri=drawn))
    if branch.last_error is not None:
        raise ValueError("illegal branch discard")
    mask = 0
    for other in branch.active_players:
        if any(a.action_type == ActionType.RON for a in branch._get_legal_actions(other)):
            mask |= 1 << ((other - seat - 1) % 4)
    return mask


def outcome(events, i, ready):
    """Factual targets from a single chosen action. Losses are positive magnitudes."""
    seat = events[i]["actor"]
    speed = ready[i]
    losses = [0, 0, 0]
    net = gain = method = draws = 0
    immediate = True
    for j in range(i + 1, len(events)):
        e = events[j]
        t = e["type"]
        if t == "end_kyoku":
            break
        own = e.get("actor") == seat
        if t == "tsumo" and own:
            draws += 1
        if t == "reach_accepted" and own:
            net -= 1000
        if t in ("hora", "ryukyoku"):
            delta = e["deltas"][seat]
            net += delta
            if t == "hora":
                if immediate and e["target"] == seat:
                    losses[(e["actor"] - seat - 1) % 4] = -delta
                if own:
                    gain = delta
                    method = 1 if e["target"] == seat else 2
        if draws <= 2 and ((ready.get(j, False) and own) or method):
            speed = True
        immediate &= t == "hora"
    return dict(speed=int(speed), losses=losses, net=net, gain=gain, method=method)


def reserved(player):
    # All matches involving these IDs are withheld from fitting. Never a feature.
    return int(hashlib.sha256(str(player["bot_id"]).encode()).hexdigest(), 16) % 16 == 0


def extract(item):
    (game, events), stride = item
    rng = random.Random(game["game_uuid"])
    prefix = PublicPrefix()
    ready, sampled = {}, []

    def collect(i, env):
        e = events[i]
        obs = env.get_observation(e["actor"])
        chosen = TILES[e["pai"]]
        hand = obs.hand.copy()
        hand.remove(next(t for t in hand if variant(t) == chosen))
        ready[i] = calculate_shanten(hand) == 0
        if rng.randrange(stride):
            return
        prefix.advance(events, i)
        p = prefix.position(obs)
        masks = [eligibility(env, obs, tile) for tile in p["legal"]]
        sampled.append((i, p, masks, p["legal"].index(chosen)))

    rows = []
    try:
        validate(game, events, collect)
        for i, p, masks, index in sampled:
            y = outcome(events, i, ready)
            if any(loss and not masks[index] & (1 << k) for k, loss in enumerate(y["losses"])):
                raise ValueError("paid without legal ron")
            player = game["players"][p["seat"]]
            rows.append(dict(p=p, masks=masks, index=index, rank=player["rank"],
                             held=reserved(player),
                             ready=int(ready[i]), **y))
    except (ValueError, StopIteration) as exc:
        return game, None, str(exc).split(" at event ")[0] or "invalid decision"
    return game, rows, None


def prepare(directory, output, day, limit, stride, workers):
    audit, rejected, accepted = {}, Counter(), []
    stream = iter_games(directory, day, limit, audit)
    output.mkdir(parents=True, exist_ok=True)
    decisions = output / "decisions.jsonl"
    with ProcessPoolExecutor(workers) as pool, decisions.open("w") as f:
        for batch in batched(stream, workers * 4):
            for game, rows, error in pool.map(extract, ((g, stride) for g in batch)):
                if error:
                    rejected[error] += 1
                    continue
                accepted.append(game)
                f.write(json.dumps(dict(reserved=any(map(reserved, game["players"])), rows=rows), separators=(",", ":")) + "\n")
    if len(accepted) < 10:
        raise ValueError(f"too few validated games, quarantined {rejected}")
    stamps = [datetime.fromisoformat(g["played_at"]) for g in accepted]
    ids = [g["game_uuid"] for g in accepted]
    splits, known = {}, set()
    begin = 0
    for name, fraction in (("train", .7), ("validation", .85), ("test", 1)):
        end = int(fraction * len(ids))
        while end < len(ids) and stamps[end - 1] == stamps[end]:
            end += 1
        if end <= begin:
            raise ValueError("empty time split")
        group = accepted[begin:end]
        held = [g for g in group if any(map(reserved, g["players"]))]
        seats = [p["bot_id"] for g in group if name != "train" or g not in held
                 for p in g["players"]]
        digest = hashlib.sha256("\n".join(ids[begin:end]).encode()).hexdigest()
        splits[name] = dict(matches=end - begin, first=stamps[begin].isoformat(),
                            last=stamps[end - 1].isoformat(), orderedIdsSha256=digest,
                            bots=len(set(seats)), reservedMatches=len(held),
                            seatsUnseenInTrain=None if name == "train" else
                            sum(s not in known for s in seats))
        if name == "train":
            known.update(seats)
        begin = end
    with decisions.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    manifest = dict(credit=CREDIT, archive=audit, stride=stride, quarantine=rejected,
                    splits=splits, decisionsSha256=digest)
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--date", default=FIRST_DAY)
    parser.add_argument("--matches", type=int, default=800)
    parser.add_argument("--stride", type=int, default=4)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    if min(args.stride, args.workers) < 1:
        parser.error("stride and workers must be positive")
    prepare(args.directory, args.output, args.date, args.matches, args.stride, args.workers)
