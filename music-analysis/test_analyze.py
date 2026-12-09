import importlib.util
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

SPEC = importlib.util.spec_from_file_location("sba_music_analysis", Path(__file__).with_name("analyze.py"))
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


class MusicAnalysisTests(unittest.TestCase):
    def test_analysis_returns_bounded_energy_and_timing_features(self):
        sr = 22050
        duration = 12
        t = np.arange(sr * duration) / sr
        # A deterministic C-major triad with a 120 BPM amplitude pulse.
        tone = (np.sin(2 * np.pi * 261.63 * t) + np.sin(2 * np.pi * 329.63 * t) + np.sin(2 * np.pi * 392.0 * t)) / 9
        pulse = 0.35 + 0.65 * (np.sin(2 * np.pi * 2 * t) > 0)
        audio = (tone * pulse).astype(np.float32)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "fixture.wav"
            sf.write(path, audio, sr)
            result = module.analyse(path)

        self.assertEqual(result["analyzer"], "librosa")
        self.assertGreater(result["duration_seconds"], 11)
        self.assertTrue(result["energy_envelope"])
        self.assertLessEqual(len(result["energy_envelope"]), module.MAX_ENERGY_POINTS)
        self.assertIn("confidence", result["tempo"])
        self.assertIn("times", result["downbeats"])
        self.assertTrue(result["sections"])
        self.assertIn("confidence", result["key"])
        self.assertTrue(result["chord_candidates"])
        self.assertTrue(all(0 <= item["normalized"] <= 1 for item in result["energy_envelope"]))


    def test_silence_does_not_receive_a_fabricated_key(self):
        sr = 22050
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "silence.wav"
            sf.write(path, np.zeros(sr * 10, dtype=np.float32), sr)
            result = module.analyse(path)
        self.assertIsNone(result["key"]["tonic"])
        self.assertEqual(result["key"]["confidence"], 0.0)
        self.assertIsNone(result["tempo"]["bpm"])

    def test_rejects_audio_longer_than_analysis_limit(self):
        class FakeAudio:
            size = 22050 * (module.MAX_SECONDS + 1)
        original_load = module.librosa.load
        try:
            module.librosa.load = lambda *args, **kwargs: (FakeAudio(), 22050)
            with self.assertRaisesRegex(ValueError, "15-minute"):
                module.analyse(Path("unused.wav"))
        finally:
            module.librosa.load = original_load


if __name__ == "__main__":
    unittest.main()
