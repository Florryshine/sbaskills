import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf

# The worker reads runtime configuration at import time; tests use harmless placeholders.
os.environ.setdefault('SUPABASE_URL', 'https://example.supabase.co')
os.environ.setdefault('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key')

import worker


class AudioProductionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.source = self.root / "tone.wav"
        sr = 22050
        t = np.arange(sr * 4) / sr
        sf.write(self.source, (0.2 * np.sin(2 * np.pi * 440 * t)).astype(np.float32), sr)

    def tearDown(self):
        self.temp.cleanup()

    def test_tempo_matching_speeds_up_when_target_bpm_is_higher(self):
        stem = self.root / "stem.wav"
        audio, sr, meta = worker.process_track(
            self.source, stem,
            {"bpm": 100, "gain_db": 0, "offset_ms": 0, "pan": 0},
            115,
        )
        self.assertAlmostEqual(meta["tempo_ratio"], 1.15, places=3)
        self.assertLess(audio.shape[-1] / sr, 3.6)
        self.assertTrue(stem.exists())

    def test_manual_pitch_shift_and_gain_are_recorded(self):
        stem = self.root / "stem.wav"
        _, _, meta = worker.process_track(
            self.source, stem,
            {"pitch_shift_semitones": 2, "gain_db": -6},
            None,
        )
        self.assertEqual(meta["pitch_shift_semitones"], 2)
        self.assertEqual(meta["gain_db"], -6)

    def test_pitch_shift_outside_safe_range_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "between -6 and \+6"):
            worker.process_track(self.source, self.root / "stem.wav",
                                 {"pitch_shift_semitones": 8}, None)

    def test_negative_offset_cannot_silently_remove_entire_track(self):
        with self.assertRaisesRegex(ValueError, "removes the entire"):
            worker.process_track(self.source, self.root / "stem.wav",
                                 {"offset_ms": -30000}, None)

    def test_mix_outputs_stereo_headroom_file(self):
        sr = 44100
        tone = np.ones((2, sr), dtype=np.float32) * 0.3
        output = self.root / "mix.wav"
        meta = worker.mix_tracks([("voice", tone, sr), ("beat", tone, sr)], output)
        data, read_sr = sf.read(output)
        self.assertEqual(read_sr, sr)
        self.assertEqual(data.shape, (sr, 2))
        self.assertLessEqual(meta["pre_master_peak"], 0.901)

    def test_unapproved_bucket_is_rejected_before_network_access(self):
        with patch.object(worker.HTTP, "get") as get:
            with self.assertRaisesRegex(ValueError, "approved SBA music bucket"):
                worker.download_track({"bucket": "external", "storage_path": "x.mp3"}, self.root / "x")
            get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
