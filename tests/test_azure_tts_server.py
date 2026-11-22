import io
import json
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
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

    def post(self, payload, headers=None):
        connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        self.addCleanup(connection.close)
        connection.request("POST", "/api/tts", json.dumps(payload), headers or {"Content-Type": "application/json"})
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


if __name__ == "__main__":
    unittest.main()