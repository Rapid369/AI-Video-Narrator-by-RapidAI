"""Tests use synthetic words only. No media, credentials or network."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

from cues import CueStore


FIRST = dict(id="p:1", startMs=0, endMs=940, text="Shot & <save>!")
SECOND = dict(id="p:2", startMs=940, endMs=3600123, text="¡Bien hecho!")


def cli(data):
    return subprocess.run(
        [sys.executable, "-B", str(Path(__file__).with_name("cues.py"))],
        input=data, capture_output=True, timeout=5, check=False,
    )


class TestCues(unittest.TestCase):
    def setUp(self):
        self.store = CueStore()
        self.addCleanup(self.store.close)
        self.job = self.store.create_job("demo")

    def test_cli_sorted_touching_windows_literal_text_utf8(self):
        result = cli(json.dumps([SECOND, FIRST]).encode())
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.decode(), (
            "WEBVTT\n\np:1\n00:00:00.000 --> 00:00:00.940\nShot &amp; &lt;save&gt;!\n\n"
            "p:2\n00:00:00.940 --> 01:00:00.123\n¡Bien hecho!\n\n"
        ))

    def test_cli_invalid_or_duplicate_fails_before_export(self):
        for payload in (b"{}", b"[", b'[{"id":"a","id":"b","startMs":0,"endMs":1,"text":"x"}]',
                        json.dumps([FIRST, FIRST]).encode()):
            with self.subTest(payload=payload):
                result = cli(payload)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, b"")

    def test_jobs_are_scoped(self):
        other = self.store.create_job("demo")
        self.store.save("demo", self.job, FIRST)
        self.assertEqual(self.store.webvtt("demo", other), "WEBVTT\n\n")
        self.assertRaises(LookupError, self.store.webvtt, "guest", self.job)
        self.assertRaises(LookupError, self.store.save, "guest", self.job, SECOND)

    def test_revisions_and_stale_rollback(self):
        self.assertEqual(self.store.save("demo", self.job, FIRST), 1)
        update = dict(FIRST, startMs=100, text="Correction")
        self.assertEqual(self.store.save("demo", self.job, update, expected_revision=1), 2)
        for version in (0, 1, 3, True, 2.0):
            with self.assertRaises(ValueError):
                self.store.save("demo", self.job, FIRST, expected_revision=version)
        track = self.store.webvtt("demo", self.job)
        self.assertIn("00:00:00.100", track)
        self.assertIn("Correction", track)
        self.assertNotIn("Shot", track)

    def test_overlap_rolls_back_failed_edit(self):
        for cue in (FIRST, SECOND):
            self.store.save("demo", self.job, cue)
        before = self.store.webvtt("demo", self.job)
        with self.assertRaisesRegex(ValueError, "overlap"):
            self.store.save("demo", self.job, dict(FIRST, endMs=941), expected_revision=1)
        self.assertEqual(self.store.webvtt("demo", self.job), before)
        with self.assertRaisesRegex(ValueError, "overlap"):
            self.store.save("demo", self.job, dict(FIRST, id="new", endMs=5000000))

    def test_malformed(self):
        for bad in ({"id": "../test"}, {"text": "a\n\nb"}, {"text": "\udc00"},
                    {"text": " "}, {"startMs": -1}, {"startMs": 940}, {"endMs": 0},
                    {"startMs": False}, {"endMs": 1.1}, {"endMs": 2**53}, {"path": "/x"}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.store.save("demo", self.job, dict(FIRST, **bad))

    def test_webvtt_directive_ids_cannot_hide_cues(self):
        for name in ("WEBVTT", "NOTE1", "REGION", "STYLE6"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "reserved"):
                self.store.save("demo", self.job, dict(FIRST, id=name))
