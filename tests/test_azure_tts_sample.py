import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree

from scripts import azure_tts_sample


class AzureSpeechSampleTests(unittest.TestCase):
    def test_request_escapes_text_and_uses_taiwan_voice(self):
        request = azure_tts_sample.build_request(
            "tea & <coffee>", azure_tts_sample.VOICES[0], "eastus", "test-key"
        )
        speak = ElementTree.fromstring(request.data)
        voice = speak.find("{http://www.w3.org/2001/10/synthesis}voice")
        self.assertIsNotNone(voice)
        self.assertEqual(voice.text, "tea & <coffee>")
        self.assertEqual(voice.attrib["name"], azure_tts_sample.VOICES[0])
        self.assertEqual(speak.attrib["{http://www.w3.org/XML/1998/namespace}lang"], "zh-TW")
        self.assertEqual(request.full_url, "https://eastus.tts.speech.microsoft.com/cognitiveservices/v1")
        self.assertEqual(request.get_header("Ocp-apim-subscription-key"), "test-key")
        self.assertEqual(request.get_header("X-microsoft-outputformat"), "audio-24khz-48kbitrate-mono-mp3")

    def test_invalid_region_is_rejected(self):
        with self.assertRaises(ValueError):
            azure_tts_sample.build_request("hello", azure_tts_sample.VOICES[0], "example.com", "key")

    def test_sample_writes_response_without_overwriting(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "sample.wav"
            arguments = ["azure_tts_sample.py", "--voice", "random", "--output", str(output)]
            environment = {"AZURE_SPEECH_KEY": "test-key", "AZURE_SPEECH_REGION": "eastus"}
            with patch.dict("os.environ", environment), patch("sys.argv", arguments):
                with patch.object(azure_tts_sample, "urlopen", return_value=io.BytesIO(b"audio")) as request:
                    self.assertEqual(azure_tts_sample.main(), 0)
                    self.assertEqual(output.read_bytes(), b"audio")
                    self.assertEqual(azure_tts_sample.main(), 1)
                    request.assert_called_once()
                    self.assertEqual(output.read_bytes(), b"audio")

    def test_random_voice_uses_selected_gender_group(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "sample.wav"
            arguments = ["azure_tts_sample.py", "--voice", "random", "--output", str(output)]
            environment = {"AZURE_SPEECH_KEY": "test-key", "AZURE_SPEECH_REGION": "eastus"}
            with patch.dict("os.environ", environment), patch("sys.argv", arguments):
                with patch.object(azure_tts_sample.random, "choice", return_value=azure_tts_sample.VOICES[1]) as choose:
                    with patch.object(azure_tts_sample, "urlopen", return_value=io.BytesIO(b"audio")) as send:
                        self.assertEqual(azure_tts_sample.main(), 0)
                        request = send.call_args.args[0]
                        speak = ElementTree.fromstring(request.data)
                        voice = speak.find("{http://www.w3.org/2001/10/synthesis}voice")
                        self.assertEqual(voice.attrib["name"], "zh-TW-YunJheNeural")
                        choose.assert_called_once_with(azure_tts_sample.VOICES)

    def test_explicit_voice_does_not_randomize(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "sample.wav"
            arguments = ["azure_tts_sample.py", "--voice", azure_tts_sample.VOICES[0], "--output", str(output)]
            environment = {"AZURE_SPEECH_KEY": "test-key", "AZURE_SPEECH_REGION": "eastus"}
            with patch.dict("os.environ", environment), patch("sys.argv", arguments):
                with patch.object(azure_tts_sample.random, "choice") as choose:
                    with patch.object(azure_tts_sample, "urlopen", return_value=io.BytesIO(b"audio")) as send:
                        self.assertEqual(azure_tts_sample.main(), 0)
                        voice = ElementTree.fromstring(send.call_args.args[0].data).find(
                            "{http://www.w3.org/2001/10/synthesis}voice"
                        )
                        self.assertEqual(voice.attrib["name"], azure_tts_sample.VOICES[0])
                        choose.assert_not_called()

    def test_default_fetches_all_voices_with_same_text(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "sample.wav"
            arguments = ["azure_tts_sample.py", "--text", "tea & coffee", "--output", str(output)]
            environment = {"AZURE_SPEECH_KEY": "test-key", "AZURE_SPEECH_REGION": "eastus"}
            responses = [io.BytesIO(voice.encode()) for voice in azure_tts_sample.VOICES]
            with patch.dict("os.environ", environment), patch("sys.argv", arguments):
                with patch.object(azure_tts_sample, "urlopen", side_effect=responses) as send:
                    self.assertEqual(azure_tts_sample.main(), 0)
                    self.assertEqual(send.call_count, 2)
                    for voice_name, call in zip(azure_tts_sample.VOICES, send.call_args_list):
                        speak = ElementTree.fromstring(call.args[0].data)
                        voice = speak.find("{http://www.w3.org/2001/10/synthesis}voice")
                        self.assertEqual(voice.attrib["name"], voice_name)
                        self.assertEqual(voice.text, "tea & coffee")
                        self.assertEqual((output.parent / f"sample-{voice_name}.wav").read_bytes(), voice_name.encode())

    def test_all_voices_checks_for_existing_files_before_requests(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "sample.wav"
            existing = output.parent / f"sample-{azure_tts_sample.VOICES[1]}.wav"
            existing.write_bytes(b"existing")
            arguments = ["azure_tts_sample.py", "--output", str(output)]
            environment = {"AZURE_SPEECH_KEY": "test-key", "AZURE_SPEECH_REGION": "eastus"}
            with patch.dict("os.environ", environment), patch("sys.argv", arguments):
                with patch.object(azure_tts_sample, "urlopen") as send:
                    self.assertEqual(azure_tts_sample.main(), 1)
                    send.assert_not_called()
                    self.assertEqual(existing.read_bytes(), b"existing")


if __name__ == "__main__":
    unittest.main()