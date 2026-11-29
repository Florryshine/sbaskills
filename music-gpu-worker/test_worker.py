import os
import sys
import unittest

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-service-role")
os.environ.setdefault("ACE_STEP_API_URL", "http://127.0.0.1:8001")

sys.path.insert(0, os.path.dirname(__file__))
import worker


class WorkerPayloadTests(unittest.TestCase):
    def test_section_lyrics_preserve_section_labels_and_text(self):
        spec = {
            "sections": [
                {"name": "verse", "lines": [{"text": "Mitochondria make energy"}]},
                {"name": "chorus", "lines": [{"text": "Cells need energy too"}]},
            ]
        }
        lyrics = worker.section_lyrics(spec)
        self.assertIn("[Verse 1]\nMitochondria make energy", lyrics)
        self.assertIn("[Chorus]\nCells need energy too", lyrics)

    def test_section_lyrics_falls_back_to_word_tokens(self):
        spec = {"sections": [{"name": "hook", "lines": [{"words": [{"text": "Shine"}, {"text": "bright"}]}]}]}
        self.assertIn("Shine bright", worker.section_lyrics(spec))

    def test_empty_lyrics_are_rejected(self):
        with self.assertRaises(ValueError):
            worker.section_lyrics({"sections": []})

    def test_query_result_unwraps_api_wrapper_and_json_result(self):
        payload = {
            "data": [{
                "status": 1,
                "result": '[{"file":"/tmp/song.wav","metas":{"duration":60}}]',
            }]
        }
        status, result, error = worker.parse_task_result(payload)
        self.assertEqual(status, 1)
        self.assertEqual(result[0]["file"], "/tmp/song.wav")
        self.assertIsNone(error)

    def test_audio_reference_extracts_file_and_metadata(self):
        ref, metadata = worker.find_audio_reference([
            {"file": "/tmp/song.wav", "metas": {"bpm": 110}}
        ])
        self.assertEqual(ref, "/tmp/song.wav")
        self.assertEqual(metadata["bpm"], 110)

    def test_style_prompt_includes_song_attributes(self):
        prompt = worker.style_prompt({
            "genre": "afrobeats", "mood": "upbeat", "tempoBpm": 108,
            "key": "G", "scale": "major",
        })
        self.assertIn("afrobeats", prompt)
        self.assertIn("108 BPM", prompt)
        self.assertIn("G major", prompt)


if __name__ == "__main__":
    unittest.main()
