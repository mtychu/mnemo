import io
import json
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from urllib.error import HTTPError
from unittest.mock import patch
from xml.etree import ElementTree

from scripts import azure_tts_server


class SpeechServerTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), azure_tts_server.SpeechHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.thread.join)
        self.addCleanup(self.server.shutdown)

    def post(self, payload, headers=None, path="/api/tts"):
        connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        self.addCleanup(connection.close)
        connection.request("POST", path, json.dumps(payload), headers or {"Content-Type": "application/json"})
        response = connection.getresponse()
        return response.status, response.read()

    def test_synthesizes_text_with_approved_voice(self):
        config = {"AZURE_SPEECH_KEY": "fake-key", "AZURE_SPEECH_REGION": "eastus"}
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server.random, "choice", return_value=azure_tts_server.VOICES[1]) as choose:
                with patch.object(azure_tts_server, "urlopen", return_value=io.BytesIO(b"audio")) as send:
                    status, body = self.post({"text": "coffee & tea"})
        self.assertEqual((status, body), (200, b"audio"))
        self.assertEqual(choose.call_args.args[0], azure_tts_server.VOICES)
        speak = ElementTree.fromstring(send.call_args.args[0].data)
        voice = speak.find("{http://www.w3.org/2001/10/synthesis}voice")
        self.assertEqual(voice.attrib["name"], "zh-TW-YunJheNeural")
        self.assertEqual(voice.text, "coffee & tea")

    def test_missing_key_and_invalid_input_do_not_call_azure(self):
        with patch.object(azure_tts_server, "load_config", return_value={"AZURE_SPEECH_KEY": "", "AZURE_SPEECH_REGION": "eastus"}):
            with patch.object(azure_tts_server, "urlopen") as send:
                self.assertEqual(self.post({"text": "hello"})[0], 503)
                self.assertEqual(self.post({"text": " "})[0], 400)
                self.assertEqual(self.post({"text": "hello"}, {"Content-Type": "application/json", "Origin": "https://example.com"})[0], 403)
                send.assert_not_called()

    def test_enrichment_returns_structured_content(self):
        examples = [
            {"sentence": "第一個例句。", "translation": "First example."},
            {"sentence": "第二個例句。", "translation": "Second example."},
        ]
        content = {"examples": examples}
        model_content = {
            "first": examples[0],
            "second": examples[1],
        }
        azure_response = io.BytesIO(json.dumps({"output_text": json.dumps(model_content)}).encode())
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen", return_value=azure_response) as send:
                status, body = self.post(
                    {
                        "word": "常見",
                        "task": "examples",
                        "definition": "common",
                        "exampleCount": 2,
                        "includeTranslation": True,
                        "userContext": "from a menu",
                    },
                    path="/api/enrich",
                )

        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), content)
        request = send.call_args.args[0]
        self.assertEqual(request.full_url, azure_tts_server.DEFAULT_LUNA_ENDPOINT)
        self.assertEqual(request.get_header("Api-key"), "fake-key")
        request_body = json.loads(request.data)
        self.assertEqual(request_body["model"], azure_tts_server.DEFAULT_LUNA_MODEL)
        self.assertFalse(request_body["store"])
        self.assertTrue(request_body["text"]["format"]["strict"])
        self.assertEqual(
            request_body["text"]["format"]["schema"]["required"],
            ["first", "second"],
        )

    def test_invalid_enrichment_input_does_not_call_azure(self):
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen") as send:
                status, body = self.post({"word": " ", "task": "examples"}, path="/api/enrich")

        self.assertEqual(status, 400)
        self.assertIn("Word must contain", json.loads(body)["error"])
        send.assert_not_called()

    def test_ai_definitions_are_requested_as_a_separate_task(self):
        model_content = {"sense1": "small feline animal", "sense2": "", "sense3": ""}
        azure_response = io.BytesIO(json.dumps({"output_text": json.dumps(model_content)}).encode())
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen", return_value=azure_response) as send:
                status, body = self.post(
                    {"word": "貓", "task": "definitions", "language": "en"},
                    path="/api/enrich",
                )

        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"definitions": ["small feline animal"]})
        request_body = json.loads(send.call_args.args[0].data)
        self.assertEqual(request_body["text"]["format"]["name"], "glyph_chinese_definitions")
        self.assertEqual(request_body["text"]["format"]["schema"]["required"], ["sense1", "sense2", "sense3"])
        self.assertEqual(json.loads(request_body["input"])["output_language"], "English")

    def test_usage_nuance_is_a_separate_localized_task(self):
        model_content = {"nuance": "Used for domestic cats."}
        azure_response = io.BytesIO(json.dumps({"output_text": json.dumps(model_content)}).encode())
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen", return_value=azure_response) as send:
                status, body = self.post(
                    {"word": "貓", "task": "nuance", "definition": "cat", "language": "en"},
                    path="/api/enrich",
                )

        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), model_content)
        request_body = json.loads(send.call_args.args[0].data)
        self.assertEqual(request_body["text"]["format"]["name"], "glyph_chinese_nuance")
        self.assertNotIn("example_count", json.loads(request_body["input"]))
        self.assertIn("one concise usage nuance", request_body["instructions"])

    def test_dictionary_translations_preserve_sense_order(self):
        model_content = {"sense1": "貓科動物", "sense2": "家貓"}
        azure_response = io.BytesIO(json.dumps({"output_text": json.dumps(model_content)}).encode())
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen", return_value=azure_response) as send:
                status, body = self.post(
                    {"word": "貓", "task": "translate_definitions", "definitions": ["feline", "domestic cat"], "language": "zh"},
                    path="/api/enrich",
                )

        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"definitions": ["貓科動物", "家貓"]})
        request_body = json.loads(send.call_args.args[0].data)
        self.assertEqual(request_body["text"]["format"]["schema"]["required"], ["sense1", "sense2"])

    def test_example_translation_is_requested_separately(self):
        azure_response = io.BytesIO(json.dumps({"output_text": json.dumps({"translation": "The bread is moldy."})}).encode())
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen", return_value=azure_response) as send:
                status, body = self.post(
                    {"word": "發黴", "task": "translate_example", "sentence": "麵包發黴了。", "language": "en"},
                    path="/api/enrich",
                )
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"translation": "The bread is moldy."})
        request_body = json.loads(send.call_args.args[0].data)
        self.assertEqual(request_body["text"]["format"]["name"], "glyph_chinese_translate_example")
        self.assertEqual(json.loads(request_body["input"])["sentence"], "麵包發黴了。")

    def test_automatic_examples_do_not_include_unrequested_translations(self):
        examples = {
            "first": {"sentence": "麵包發黴了。", "translation": "Unrequested translation."},
            "second": {"sentence": "牆壁發黴了。", "translation": "Another unrequested translation."},
        }
        azure_response = io.BytesIO(json.dumps({"output_text": json.dumps(examples)}).encode())
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen", return_value=azure_response) as send:
                status, body = self.post(
                    {"word": "發黴", "task": "examples", "exampleCount": 2, "includeTranslation": False},
                    path="/api/enrich",
                )
        self.assertEqual(status, 200)
        self.assertEqual([item["translation"] for item in json.loads(body)["examples"]], ["", ""])
        self.assertEqual(json.loads(json.loads(send.call_args.args[0].data)["input"])["example_count"], 2)

    def test_missing_luna_deployment_returns_actionable_error(self):
        config = {
            "AZURE_LUNA_KEY": "fake-key",
            "AZURE_LUNA_ENDPOINT": azure_tts_server.DEFAULT_LUNA_ENDPOINT,
            "AZURE_LUNA_DEPLOYMENT": azure_tts_server.DEFAULT_LUNA_MODEL,
        }
        error = HTTPError("https://example.test", 404, "Not Found", None, io.BytesIO(b""))
        with patch.object(azure_tts_server, "load_config", return_value=config):
            with patch.object(azure_tts_server, "urlopen", side_effect=error):
                status, body = self.post({"word": "便宜", "task": "examples"}, path="/api/enrich")

        self.assertEqual(status, 502)
        self.assertIn("AZURE_LUNA_DEPLOYMENT", json.loads(body)["error"])


if __name__ == "__main__":
    unittest.main()