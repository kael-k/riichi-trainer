"""Download or read one explicitly selected, licensed RiichiLab ranked replay day."""

import argparse
import gzip
import hashlib
import io
import json
import re
import tempfile
import zipfile
import zlib
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.request import urlopen
from uuid import UUID

ORIGIN = "https://logs.riichi.dev/"
PREFIX = "archives/mjai/v1/"
INDEX = ORIGIN + PREFIX + "latest.json"
FIRST_DAY = "2026-12-13"
PILOT_SHA256 = "e1f578e4b6d38f02bf2099927eb835399a69f734771e79a118567402647e9c63"
CREDIT = (
    "RiichiLab (https://riichi.dev/games/downloads), CC BY 4.0 "
    "https://creativecommons.org/licenses/by/4.0/ — filtered and sampled ranked "
    "replays, transformed into training features and outcome labels."
)
MIB = 1 << 20


def _day(day):
    if date.fromisoformat(day).isoformat() != day or day < FIRST_DAY:
        raise ValueError(f"expected YYYY-MM-DD on or after {FIRST_DAY} UTC")


def _record(index, day):
    _day(day)
    if index.get("schema_version") != 1:
        raise ValueError("unsupported RiichiLab index")
    rows = [r for r in index["dates"] if r["date"] == day]
    if len(rows) != 1:
        raise ValueError(f"expected a single archive for {day}")
    row = rows[0]
    sha = row["sha256"]
    if (not re.fullmatch("[0-9a-f]{64}", sha)
            or (day == FIRST_DAY and sha != PILOT_SHA256)
            or row["path"] != f"{PREFIX}{day}.{sha}.zip"
            or not 0 < row["bytes"] <= 512 * MIB
            or not 0 < row["games_4p"] <= 100_000
            or not 0 <= row["games_3p"] <= 100_000):
        raise ValueError("invalid archive path, size, counts or SHA-256 pin")
    return row


def _verify(stream, row):
    if stream.seek(0, 2) != row["bytes"]:
        raise ValueError("archive size mismatch")
    stream.seek(0)
    if hashlib.file_digest(stream, "sha256").hexdigest() != row["sha256"]:
        raise ValueError("archive SHA-256 mismatch")


def _fetch(url, destination, maximum):
    with urlopen(url, timeout=60) as response:
        if response.geturl() != url:
            raise ValueError("unexpected archive redirect")
        while chunk := response.read(MIB):
            maximum -= len(chunk)
            if maximum < 0:
                raise ValueError("download exceeds size bound")
            destination.write(chunk)


def download(directory: Path, day: str):
    """Fetch at most one daily ZIP. Never replace a corrupt cached archive."""
    _day(day)
    index = directory / "index.json"
    target = directory / f"{day}.zip"
    if index.exists():
        data = json.loads(index.read_bytes())
    else:
        data = {"dates": []}
    if not any(r["date"] == day for r in data["dates"]):
        fresh = io.BytesIO()
        _fetch(INDEX, fresh, 2 * MIB)
        data = json.loads(fresh.getvalue())
        _record(data, day)
        directory.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=directory) as temp:
            snapshot = Path(temp) / "index.json"
            snapshot.write_bytes(fresh.getvalue())
            snapshot.replace(index)
    row = _record(data, day)
    if not target.exists():
        with tempfile.TemporaryDirectory(dir=directory) as temp:
            partial = Path(temp) / "day.zip"
            with partial.open("w+b") as stream:
                _fetch(ORIGIN + row["path"], stream, row["bytes"])
                _verify(stream, row)
            partial.replace(target)
    else:
        with target.open("rb") as stream:
            _verify(stream, row)
    return row


def _read(z, name, bound):
    if z.getinfo(name).file_size > bound:
        raise ValueError("oversized ZIP member")
    return z.read(name)


def _exclude(game, day):
    if game["player_count"] != 4:
        return "not_yonma"
    if game.get("game_mode", "hanchan") != "hanchan":
        return "not_hanchan"
    players = game["players"]
    if len(players) != 4 or any(
        type(p.get("bot_id")) is not int or p["bot_id"] <= 0
        or p.get("human_id") is not None or p.get("is_human")
        for p in players
    ):
        return "not_four_bots"
    if any(p.get("is_penalized") is not False for p in players):
        return "penalized_or_unknown"
    if any(p.get("is_disconnected") is not False for p in players):
        return "disconnected_or_unknown"
    if any(p.get("is_defaulted") or p.get("is_timed_out") for p in players):
        return "defaulted"
    stamp = datetime.fromisoformat(game["played_at"])
    if stamp.tzinfo != timezone.utc or stamp.date().isoformat() != day:
        return "outside_day"
    if str(UUID(game["game_uuid"])) != game["game_uuid"]:
        return "invalid_uuid"
    players.sort(key=lambda p: p["seat"])
    if ([p["seat"] for p in players] != [0, 1, 2, 3]
            or len({p["bot_id"] for p in players}) != 4
            or any(type(p["score"]) is not int for p in players)
            or sum(p["score"] for p in players) != 100_000
            or [p["rank"] for p in sorted(players, key=lambda p: -p["score"])] != [1, 2, 3, 4]):
        return "invalid_result"
    return None


def _log(z, game_id, checks):
    packed = _read(z, f"logs/{game_id}.jsonl.gz", MIB)
    with gzip.GzipFile(fileobj=io.BytesIO(packed)) as stream:
        raw = stream.read(MIB + 1)
    if len(raw) > MIB:
        raise ValueError("oversized replay")
    events = [json.loads(line) for line in raw.splitlines()]
    if (len(events) < 3 or events[0]["type"] != "start_game"
            or events[-1]["type"] != "end_game"
            or events[0].get("game_uuid", game_id) != game_id):
        return None, "incomplete_or_mismatched"
    # Some games finishing right after the cutover began before UUIDs were added.
    checks["no_header_uuid"] += int("game_uuid" not in events[0])
    for event in events:
        if event["type"] == "action_ack":
            checks["action_acks"] += 1
        if (event["type"] in ("timeout", "disconnect", "defaulted")
                or event.get("status") == "defaulted" or event.get("defaulted")):
            return None, "defaulted"
        if (event["type"] == "chombo" or event.get("status") in ("rejected", "unparseable")
                or str(event.get("reason", "")).lower().startswith(("error:", "chombo"))):
            return None, "chombo"
    return events, None


def iter_games(directory: Path, day: str, limit: int, audit: dict):
    """Offline. Sample chronological midpoints after metadata screening, without replacement.

    Ranked archives are hanchan (https://riichi.dev/docs/ranked). MJAI alone
    cannot distinguish every timeout from a voluntary tsumogiri or pass.
    """
    _day(day)
    if type(limit) is not int or limit <= 0:
        raise ValueError("limit must be positive")
    row = _record(json.loads((directory / "index.json").read_bytes()), day)
    rejected = Counter()
    checks = {"action_acks": 0, "no_header_uuid": 0,
              "limitation": "Unmarked timeout discards and passes are indistinguishable."}
    audit.update(source=ORIGIN + row["path"], credit=CREDIT, date=day,
                 sha256=row["sha256"], bytes=row["bytes"], games_4p=row["games_4p"],
                 games_3p=row["games_3p"], rejected=rejected, log_checks=checks, yielded=0)
    with (directory / f"{day}.zip").open("rb") as stream:
        _verify(stream, row)
        with zipfile.ZipFile(stream) as z:
            if len(set(z.namelist())) != len(z.filelist):
                raise ValueError("duplicate ZIP members")
            meta = json.loads(_read(z, "games.json", 64 * MIB))
            games = meta["games"]
            if (meta["schema_version"] != 1 or meta["date"] != day
                    or len(games) != row["games_3p"] + row["games_4p"]
                    or sum(g["player_count"] == 4 for g in games) != row["games_4p"]
                    or len({g["game_uuid"] for g in games}) != len(games)):
                raise ValueError("inconsistent or duplicate game metadata")
            eligible = []
            for game in games:
                try:
                    reason = _exclude(game, day)
                except (KeyError, ValueError, TypeError):
                    reason = "invalid_metadata"
                if reason:
                    rejected[reason] += 1
                else:
                    eligible.append(game)
            eligible.sort(key=lambda g: (datetime.fromisoformat(g["played_at"]), g["game_uuid"]))
            n = min(len(eligible), limit)
            audit.update(eligible=len(eligible), sampled=n)
            for i in range(n):
                game = eligible[(2 * i + 1) * len(eligible) // (2 * n)]
                try:
                    events, reason = _log(z, game["game_uuid"], checks)
                except (KeyError, ValueError, TypeError, EOFError, gzip.BadGzipFile, zlib.error):
                    reason = "invalid_log"
                if reason:
                    rejected[reason] += 1
                else:
                    audit["yielded"] += 1
                    yield game, events


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--date", required=True)
    args = parser.parse_args()
    print(json.dumps(download(args.directory, args.date), indent=2))
    print(CREDIT)
