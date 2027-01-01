"""Tiny synthetic archives. No network or real replay fixtures."""

import gzip
import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
from uuid import UUID

if __package__:
    from . import archive
else:
    import archive

DAY = "2026-12-14"


def game(i):
    return {
        "game_uuid": str(UUID(int=i)),
        "played_at": f"{DAY}T{i:02}:00:00Z",
        "player_count": 4,
        "players": [
            dict(seat=j, bot_id=j + 1, rank=j + 1, score=25_000,
                 is_penalized=False, is_disconnected=False)
            for j in reversed(range(4))
        ],
    }


def fixture(games, extra=None):
    """Logs have just enough framing for the archive layer, not legal replay."""
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        z.writestr("games.json", json.dumps(dict(schema_version=1, date=DAY, games=games)))
        for i, g in enumerate(games):
            uid = g["game_uuid"]
            events = [{"type": "start_game", "game_uuid": uid},
                      (extra or {}).get(i, {"type": "end_kyoku"}), {"type": "end_game"}]
            payload = "\n".join(map(json.dumps, events)).encode()
            z.writestr(f"logs/{uid}.jsonl.gz", gzip.compress(payload, mtime=0))
    blob = data.getvalue()
    digest = hashlib.sha256(blob).hexdigest()
    count = sum(g["player_count"] == 4 for g in games)
    row = dict(date=DAY, sha256=digest, bytes=len(blob), games_4p=count,
               games_3p=len(games) - count, path=f"{archive.PREFIX}{DAY}.{digest}.zip")
    return {"schema_version": 1, "dates": [row]}, blob


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.audit = {}

    def load(self, games, extra=None, limit=100):
        index, data = fixture(games, extra)
        (self.directory / "index.json").write_text(json.dumps(index))
        (self.directory / f"{DAY}.zip").write_bytes(data)
        return list(archive.iter_games(self.directory, DAY, limit, self.audit))

    def test_cutoff_and_selection_are_explicit(self):
        with patch.object(archive, "_fetch") as fetch:
            for bad_day in ("2026-12-12", "20261213", "../2026-12-13"):
                with self.assertRaises(ValueError):
                    archive.download(self.directory, bad_day)
            fetch.assert_not_called()
        with self.assertRaises(ValueError):
            list(archive.iter_games(self.directory, DAY, 0, {}))

    def test_validate_pilot_pin_and_path(self):
        index, _ = fixture([game(1)])
        row = index["dates"][0]
        row["date"] = archive.FIRST_DAY
        row["path"] = f"{archive.PREFIX}{archive.FIRST_DAY}.{row['sha256']}.zip"
        with self.assertRaises(ValueError):
            archive._record(index, archive.FIRST_DAY)
        row["date"] = DAY
        row["path"] = "../other.zip"
        with self.assertRaises(ValueError):
            archive._record(index, DAY)

    def test_cached_download_and_read_both_verify_hash(self):
        index, blob = fixture([game(1)])
        row = index["dates"][0]
        urls = []

        def fetch(url, out, maximum):
            urls.append(url)
            out.write(json.dumps(index).encode() if url == archive.INDEX else blob)

        with patch.object(archive, "_fetch", fetch):
            self.assertEqual(archive.download(self.directory, DAY), row)
            self.assertEqual(archive.download(self.directory, DAY), row)
            (self.directory / f"{DAY}.zip").write_bytes(b"!" + blob[1:])
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                archive.download(self.directory, DAY)
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                list(archive.iter_games(self.directory, DAY, 1, {}))
        self.assertEqual(urls, [archive.INDEX, archive.ORIGIN + row["path"]])

    def test_chronological_midpoints_seat_order_and_audit(self):
        games = [game(i) for i in reversed(range(8))]
        selected = self.load(games, limit=2)
        self.assertEqual([g["game_uuid"] for g, _ in selected],
                         [game(2)["game_uuid"], game(6)["game_uuid"]])
        self.assertEqual([p["seat"] for p in selected[0][0]["players"]], list(range(4)))
        self.assertEqual(self.audit["eligible"], 8)
        self.assertEqual(self.audit["yielded"], 2)
        self.assertEqual(self.audit["log_checks"]["action_acks"], 0)
        self.assertNotIn("bot_id", json.dumps(self.audit))

    def test_ineligible_and_defaulted_games_are_excluded(self):
        games = [game(i) for i in range(10)]
        games[0]["player_count"] = 3
        games[1]["players"][0]["bot_id"] = None
        games[2]["players"][1]["is_penalized"] = True
        games[3]["players"][2]["is_disconnected"] = True
        games[4]["played_at"] = "2026-12-12T23:59:59Z"
        games[5]["players"][0]["score"] = 0
        games[6]["game_mode"] = "tonpu"
        selected = self.load(games, {
            7: {"type": "ryukyoku", "reason": "Error: Illegal Action by Player 1"},
            8: {"type": "action_ack", "status": "defaulted"},
        })
        self.assertEqual([g for g, _ in selected], [games[9] | {"players": games[9]["players"][::-1]}])
        self.assertEqual(self.audit["sampled"], 3)
        self.assertEqual(self.audit["log_checks"]["action_acks"], 1)
        self.assertEqual(self.audit["rejected"]["chombo"], 1)
        self.assertEqual(self.audit["rejected"]["defaulted"], 1)
        self.assertEqual(sum(self.audit["rejected"].values()), 9)


if __name__ == "__main__":
    unittest.main()
