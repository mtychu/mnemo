"""Serve Chinese and Japanese speech and enrichment to Mnemo."""

import json
import os
import random
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from scripts.azure_tts_sample import build_request

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
VOICES = ("zh-TW-HsiaoChenNeural", "zh-TW-YunJheNeural")
VOICES_BY_LANGUAGE = {
    "zh": VOICES,
    "ja": ("ja-JP-NanamiNeural", "ja-JP-KeitaNeural"),
}
MAX_BODY_BYTES = 8192
DEFAULT_LUNA_ENDPOINT = "https://mnemo-ai.services.ai.azure.com/openai/v1/responses"
DEFAULT_LUNA_MODEL = "gpt-6-luna"

def build_output_schema(task: str, example_count: int, definition_count: int = 0) -> dict[str, object]:
    if task == "translate_definitions":
        names = [f"sense{index}" for index in range(1, definition_count + 1)]
        return {
            "type": "object",
            "properties": {name: {"type": "string"} for name in names},
            "required": names,
            "additionalProperties": False,
        }
    if task == "definitions":
        return {
            "type": "object",
            "properties": {f"sense{index}": {"type": "string"} for index in range(1, 4)},
            "required": ["sense1", "sense2", "sense3"],
            "additionalProperties": False,
        }
    if task == "nuance":
        return {
            "type": "object",
            "properties": {"nuance": {"type": "string"}},
            "required": ["nuance"],
            "additionalProperties": False,
        }
    if task == "part_of_speech":
        return {
            "type": "object",
            "properties": {"part_of_speech": {"type": "string"}},
            "required": ["part_of_speech"],
            "additionalProperties": False,
        }
    if task == "translate_example":
        return {
            "type": "object",
            "properties": {"translation": {"type": "string"}},
            "required": ["translation"],
            "additionalProperties": False,
        }
    if task == "word_lookup":
        candidate_names = [f"candidate{index}" for index in range(1, 4)]
        candidate_schema = {
            "type": "object",
            "properties": {
                "target": {"type": "string"},
                "simplified": {"type": "string"},
                "reading": {"type": "string"},
                "definition": {"type": "string"},
                "nuance": {"type": "string"},
            },
            "required": ["target", "simplified", "definition", "nuance"],
            "additionalProperties": False,
        }
        return {
            "type": "object",
            "properties": {name: candidate_schema for name in candidate_names},
            "required": candidate_names,
            "additionalProperties": False,
        }

    example_properties: dict[str, object] = {
        "sentence": {"type": "string"},
        "reading": {"type": "string"},
        "translation": {"type": "string"},
    }
    example_required = ["sentence", "translation"]
    if task == "output":
        example_properties["nuance"] = {"type": "string"}
        example_properties["tone"] = {"type": "string", "enum": ["conversational", "neutral", "formal"]}
        example_required.extend(["nuance", "tone"])
    example_schema = {
        "type": "object",
        "properties": example_properties,
        "required": example_required,
        "additionalProperties": False,
    }
    if task == "output":
        return {
            "type": "object",
            "properties": {
                "candidates": {
                    "type": "array",
                    "items": example_schema,
                    "minItems": example_count,
                    "maxItems": example_count,
                }
            },
            "required": ["candidates"],
            "additionalProperties": False,
        }
    ordinals = ["first", "second", "third", "fourth", "fifth", "sixth"]
    names = ordinals[:example_count]
    return {
        "type": "object",
        "properties": {name: example_schema for name in names},
        "required": names,
        "additionalProperties": False,
    }


def load_config(path: Path = ENV_FILE) -> dict[str, str]:
    values = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            name, separator, value = line.partition("=")
            if separator and name.strip() in (
                "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION", "AZURE_LUNA_KEY",
                "AZURE_LUNA_ENDPOINT", "AZURE_LUNA_DEPLOYMENT",
            ):
                values[name.strip()] = value.strip()
    config = {
        name: os.environ.get(name, values.get(name, "")).strip()
        for name in (
            "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION", "AZURE_LUNA_KEY",
            "AZURE_LUNA_ENDPOINT", "AZURE_LUNA_DEPLOYMENT",
        )
    }
    config["AZURE_LUNA_ENDPOINT"] = config["AZURE_LUNA_ENDPOINT"] or DEFAULT_LUNA_ENDPOINT
    config["AZURE_LUNA_DEPLOYMENT"] = config["AZURE_LUNA_DEPLOYMENT"] or DEFAULT_LUNA_MODEL
    return config


def build_luna_request(payload: dict[str, object], config: dict[str, str]) -> Request:
    word = payload.get("word")
    task = payload.get("task")
    definition = payload.get("definition", "")
    definitions = payload.get("definitions", [])
    user_context = payload.get("userContext", "")
    sentence = payload.get("sentence", "")
    language = payload.get("language", "en")
    source_language = payload.get("sourceLanguage", "en")
    target_language = payload.get("targetLanguage", language if language in ("zh", "ja") else "zh")
    example_count = payload.get("exampleCount", 1)
    include_translation = payload.get("includeTranslation", False)
    difficulty = payload.get("difficulty", "advanced")
    avoid_examples = payload.get("avoidExamples", [])
    output_tone = payload.get("outputTone")
    if output_tone is not None and output_tone not in ("conversational", "neutral", "formal"):
        raise ValueError("Output tone must be conversational, neutral, or formal.")
    if not isinstance(word, str) or not word.strip() or len(word) > 100:
        raise ValueError("Word must contain 1 to 100 characters.")
    if task not in ("definitions", "translate_definitions", "translate_example", "word_lookup", "nuance", "examples", "output", "part_of_speech"):
        raise ValueError("Invalid enrichment task.")
    if task == "translate_example" and (not isinstance(sentence, str) or not sentence.strip() or len(sentence) > 500):
        raise ValueError("Example sentence must contain 1 to 500 characters.")
    if task == "translate_definitions" and (
        not isinstance(definitions, list)
        or not 1 <= len(definitions) <= 50
        or not all(isinstance(item, str) and item.strip() and len(item) <= 500 for item in definitions)
    ):
        raise ValueError("Provide 1 to 50 dictionary definitions to translate.")
    if not isinstance(definition, str) or len(definition) > 500:
        raise ValueError("Definition must be at most 500 characters.")
    if not isinstance(user_context, str) or len(user_context) > 1000:
        raise ValueError("Context must be at most 1000 characters.")
    if language not in ("en", "zh", "ja"):
        raise ValueError("Language must be en, zh, or ja.")
    if source_language not in ("en", "zh", "ja") or target_language not in ("zh", "ja"):
        raise ValueError("Source or target language is unsupported.")
    if task == "examples" and (type(example_count) is not int or example_count not in range(1, 7) or not isinstance(include_translation, bool)):
        raise ValueError("Examples must request between one and six sentences and a translation setting.")
    output_counts = (1, 2, 3) if output_tone else (2, 3)
    if task == "output" and (type(example_count) is not int or example_count not in output_counts or not isinstance(include_translation, bool)):
        raise ValueError("Output must request two or three candidates and a translation setting.")
    if task in ("examples", "output") and difficulty not in ("beginner", "intermediate", "advanced"):
        raise ValueError("Examples difficulty must be beginner, intermediate, or advanced.")
    if task in ("examples", "output") and (
        not isinstance(avoid_examples, list)
        or len(avoid_examples) > 10
        or not all(isinstance(item, str) and len(item) <= 500 for item in avoid_examples)
    ):
        raise ValueError("Examples must provide at most 10 previous sentences to avoid.")

    endpoint = config["AZURE_LUNA_ENDPOINT"].strip()
    parsed_endpoint = urlsplit(endpoint)
    if (
        parsed_endpoint.scheme != "https"
        or parsed_endpoint.hostname not in (
            "mnemo-ai.services.ai.azure.com",
            "mnemo-ai.openai.azure.com",
        )
        or parsed_endpoint.path.rstrip("/") != "/openai/v1/responses"
        or parsed_endpoint.query
        or parsed_endpoint.fragment
    ):
        raise ValueError("Luna endpoint must be the configured Azure OpenAI Responses URL.")

    language_names = {"en": "English", "zh": "Traditional Chinese", "ja": "Japanese"}
    prompt = {
        "word": word.strip(),
        "selected_definition": definition.strip(),
        "learner_context": user_context.strip(),
        "output_language": language_names[language],
        "source_language": language_names[source_language],
        "target_language": language_names[target_language],
    }
    if task in ("examples", "output"):
        prompt["example_count"] = example_count
        prompt["include_english_translation"] = include_translation
        prompt["difficulty"] = difficulty
        prompt["avoid_examples"] = avoid_examples
        if task == "output" and output_tone:
            prompt["required_tone"] = output_tone
    elif task == "translate_definitions":
        prompt["dictionary_definitions"] = definitions
    elif task == "translate_example":
        prompt["sentence"] = sentence.strip()

    task_instructions = {
        "definitions": (
            "Give up to three concise dictionary-style definitions in the requested "
            "output language. Put each sense in its matching sense slot; leave unused slots empty."
        ),
        "translate_definitions": (
            "Translate each dictionary definition into the requested output_language, keeping the original order and meaning. "
            "Put each translation in its corresponding sense slot."
        ),
        "nuance": (
            "Give one concise usage nuance in the requested output language. Avoid generic filler; "
            "if the word has no notable nuance, say so plainly."
        ),
        "translate_example": "Translate the example sentence into the requested output_language. Return only the translation.",
        "word_lookup": (
            "The word field is a source-language lookup. Return up to three distinct headwords in target_language that naturally express it. "
            "Prefer common dictionary headwords over full example sentences. Fill unused candidate objects with empty strings. "
            "Include the simplified form when applicable (otherwise repeat target), reading for the target word (kana for Japanese; "
            "Pinyin for Chinese), a concise definition in source_language, and a short distinction note in source_language."
        ),
        "part_of_speech": (
            "Identify the word's primary part of speech in target_language. Return one concise standard label. "
            "For Chinese, examples include 名詞, 動詞, 形容詞, 副詞, 代名詞, and 介系詞. "
            "For Japanese, examples include 名詞, 動詞, 形容詞, 形容動詞, 副詞, and 助詞."
        ),
        "output": (
            f"Return exactly {example_count} distinct expressions in target_language that convey the learner's "
            "intended meaning in the supplied context. The intended meaning is in the word field. "
            "Use a concise word or short phrase when that is naturally sufficient; use a full sentence only "
            "when the situation requires it. Tailor each candidate to the learner context, register, and social "
            "setting. Provide a back-translation in source_language and one concise usage note in source_language. "
            "Write the entire translation and usage note only in source_language, with no parenthetical text in another language "
            "and do not quote any target-language wording. "
            "For Japanese, provide the kana reading of each expression. For Chinese, leave reading empty. "
            "Use the required_tone field exactly when present and label the candidate's tone. "
            "Do not invent unnecessary differences, and do not repeat or lightly paraphrase avoid_examples. "
            f"Target {difficulty} difficulty and return exactly {example_count} populated objects."
        ),
        "examples": (
            f"Return exactly {example_count} natural {prompt['target_language']} example sentence(s) using the "
            "word in the selected sense. Write examples in Traditional Chinese. If the selected definition "
            "contains multiple meanings separated by semicolons, distribute examples across distinct meanings "
            "when natural and make each context clarify which meaning is intended. For Japanese, provide the full kana reading. "
            "For Chinese, leave reading empty. "
            "Do not repeat or lightly paraphrase any avoid_examples. "
            f"Target {difficulty} difficulty. For beginner difficulty, use short, concrete sentences "
            "with common grammar and no idioms, literary wording, embedded clauses, or extra names. "
            "For intermediate difficulty, use natural everyday Taiwan Mandarin with moderate context. "
            "For advanced difficulty, use fluent native-level target-language wording with natural collocations, "
            "register, and realistic context; do not artificially simplify vocabulary or syntax. "
            "The target word should be the only genuinely unfamiliar word at beginner level only. "
            f"Return exactly {example_count} populated example objects and no extras. "
            + (f"Include a concise {language_names[source_language]} translation for each sentence." if include_translation else "Leave translations empty.")
        ),
    }
    request_body = {
        "model": config["AZURE_LUNA_DEPLOYMENT"],
        "store": False,
        "max_output_tokens": 8192,
        "reasoning": {"effort": "low"},
        "instructions": (
            "You help a learner of Taiwan Mandarin. Use the selected sense and learner context, "
            "and follow the task exactly. Do not include unrequested fields or markdown. "
            + task_instructions[task]
        ),
        "input": json.dumps(prompt, ensure_ascii=False),
        "text": {
            "format": {
                "type": "json_schema",
                "name": f"glyph_chinese_{task}",
                "strict": True,
                "schema": build_output_schema(
                    task,
                    example_count if task == "examples" else 1,
                    len(definitions) if task == "translate_definitions" else 0,
                ),
            }
        },
    }
    return Request(
        endpoint,
        data=json.dumps(request_body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "api-key": config["AZURE_LUNA_KEY"]},
        method="POST",
    )


def generate_card_content(
    request: Request,
    task: str,
    example_count: int = 1,
    include_translation: bool = False,
    definition_count: int = 0,
) -> dict[str, object]:
    with urlopen(request, timeout=60) as response:
        response_data = json.load(response)

    if not isinstance(response_data, dict):
        raise ValueError("Azure returned an invalid response.")
    if response_data.get("status") == "incomplete":
        raise ValueError("Azure generation was incomplete. Try again.")

    output_text = response_data.get("output_text")
    if not isinstance(output_text, str):
        output_text = "".join(
            content.get("text", "")
            for item in response_data.get("output", [])
            if item.get("type") == "message"
            for content in item.get("content", [])
            if content.get("type") == "output_text"
        )
    if not output_text.strip():
        raise ValueError("Azure returned no structured card content.")
    content = json.loads(output_text)
    if not isinstance(content, dict):
        raise ValueError("Azure returned invalid structured card content.")
    if task == "translate_definitions":
        translations = [content.get(f"sense{index}") for index in range(1, definition_count + 1)]
        if not all(isinstance(value, str) and value.strip() for value in translations):
            raise ValueError("The model returned invalid translated definitions.")
        return {"definitions": translations}
    if task == "definitions":
        definitions = [content.get(f"sense{index}", "") for index in range(1, 4)]
        if not all(isinstance(value, str) for value in definitions):
            raise ValueError("The model returned invalid definitions.")
        definitions = [value.strip() for value in definitions]
        content = {"definitions": [value for value in definitions if value]}
        if not content["definitions"]:
            raise ValueError("The model returned no definitions.")
        return content
    if task == "nuance":
        nuance = content.get("nuance")
        if not isinstance(nuance, str) or not nuance.strip():
            raise ValueError("The model returned no usage nuance.")
        return {"nuance": nuance.strip()}
    if task == "part_of_speech":
        part_of_speech = content.get("part_of_speech")
        if not isinstance(part_of_speech, str) or not part_of_speech.strip():
            raise ValueError("The model returned no part of speech.")
        return {"partOfSpeech": part_of_speech.strip()}
    if task == "word_lookup":
        candidates = []
        for index in range(1, 4):
            value = content.get(f"candidate{index}")
            if not isinstance(value, dict):
                raise ValueError("The model returned an invalid word lookup candidate.")
            target = value.get("target")
            if not isinstance(target, str):
                raise ValueError("The model returned an invalid target word.")
            if not target.strip():
                continue
            simplified = value.get("simplified")
            reading = value.get("reading", "")
            definition = value.get("definition")
            nuance = value.get("nuance")
            if not all(isinstance(item, str) for item in (simplified, reading, definition, nuance)):
                raise ValueError("The model returned invalid word lookup details.")
            candidates.append({
                "word": target.strip(),
                "simplified": simplified.strip() or target.strip(),
                "reading": reading.strip(),
                "definition": definition.strip(),
                "nuance": nuance.strip(),
            })
        if not candidates:
            raise ValueError("The model returned no matching target-language headwords.")
        return {"wordLookup": candidates}
    if task == "translate_example":
        translation = content.get("translation")
        if not isinstance(translation, str) or not translation.strip():
            raise ValueError("The model returned no example translation.")
        return {"translation": translation.strip()}

    if task == "output":
        examples = content.get("candidates", [])
    else:
        ordinals = ["first", "second", "third", "fourth", "fifth", "sixth"]
        examples = [content.get(ordinals[index - 1], content.get(f"example{index}", {})) for index in range(1, example_count + 1)]
    for example in examples:
        if not isinstance(example, dict) or not isinstance(example.get("sentence"), str) or not example["sentence"].strip():
            raise ValueError("The model returned an invalid example sentence.")
        if not isinstance(example.get("translation"), str):
            raise ValueError("The model returned an invalid translation.")
        if not include_translation:
            example["translation"] = ""
    return {"examples": examples}


def text_matches_source_language(value: str, source_language: object) -> bool:
    if source_language == "en":
        return re.search(r"[\u3040-\u30ff\u3400-\u9fff]", value) is None
    if source_language == "zh":
        return re.search(r"[\u3040-\u30ffA-Za-z]", value) is None
    if source_language == "ja":
        return re.search(r"[A-Za-z]", value) is None
    return True


def generate_requested_content(payload: dict[str, object], config: dict[str, str]) -> dict[str, object]:
    if payload.get("task") == "output":
        requested = int(payload.get("exampleCount", 1))
        tones = ["conversational", "formal"] if requested == 2 else ["conversational", "neutral", "formal"] if requested >= 3 else ["neutral"]
        examples = []
        for index, tone in enumerate(tones[:requested]):
            attempts = 0
            while attempts < 3 and len(examples) <= index:
                attempts += 1
                seen = [str(example.get("sentence", "")) for example in examples]
                followup = {
                    **payload,
                    "exampleCount": 1,
                    "outputTone": tone,
                    "avoidExamples": [*payload.get("avoidExamples", []), *seen],
                }
                extra = generate_card_content(
                    build_luna_request(followup, config),
                    "output",
                    1,
                    bool(payload.get("includeTranslation", False)),
                    0,
                ).get("examples", [])
                for example in extra:
                    sentence = str(example.get("sentence", ""))
                    nuance = str(example.get("nuance", ""))
                    if (
                        sentence
                        and nuance
                        and text_matches_source_language(nuance, payload.get("sourceLanguage", "en"))
                        and text_matches_source_language(str(example.get("translation", "")), payload.get("sourceLanguage", "en"))
                        and all(existing.get("sentence") != sentence for existing in examples)
                    ):
                        example["tone"] = tone
                        examples.append(example)
                        break
            if len(examples) <= index:
                raise ValueError(f"Output generation failed to produce a {tone} candidate.")
        return {"examples": examples[:requested]}

    request = build_luna_request(payload, config)
    content = generate_card_content(
        request,
        str(payload["task"]),
        int(payload.get("exampleCount", 1)),
        bool(payload.get("includeTranslation", False)),
        len(payload.get("definitions", [])) if payload["task"] == "translate_definitions" else 0,
    )
    return content


class SpeechHandler(BaseHTTPRequestHandler):
    def respond(self, status: int, content_type: str, data: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def error_response(self, status: int, message: str) -> None:
        self.respond(status, "application/json", json.dumps({"error": message}).encode())

    def do_POST(self) -> None:
        origin = self.headers.get("Origin")
        host = urlsplit(f"http://{self.headers.get('Host', '')}").hostname
        if host not in ("localhost", "127.0.0.1"):
            self.error_response(403, "Invalid host.")
            return
        if origin:
            parsed_origin = urlsplit(origin)
            if parsed_origin.scheme != "http" or parsed_origin.hostname not in ("localhost", "127.0.0.1"):
                self.error_response(403, "Invalid origin.")
                return
        if self.path not in ("/api/tts", "/api/enrich"):
            self.error_response(404, "Not found.")
            return
        if self.headers.get_content_type() != "application/json":
            self.error_response(415, "Expected JSON.")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_BODY_BYTES:
                raise ValueError("Invalid request size.")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError("Expected an object payload.")
            if self.path == "/api/tts":
                text = payload.get("text")
                speech_language = payload.get("language", "zh")
                if not isinstance(text, str) or not text.strip() or len(text) > 500:
                    raise ValueError("Text must contain 1 to 500 characters.")
                if speech_language not in VOICES_BY_LANGUAGE:
                    raise ValueError("Speech language must be zh or ja.")
        except (ValueError, UnicodeDecodeError):
            self.error_response(400, "Provide valid JSON with an object payload.")
            return

        config = load_config()
        if self.path == "/api/enrich":
            if not config["AZURE_LUNA_KEY"]:
                self.error_response(503, "Set AZURE_LUNA_KEY in the root .env file.")
                return
            try:
                request = build_luna_request(payload, config)
            except ValueError as error:
                self.error_response(400, str(error))
                return
            try:
                content = generate_requested_content(payload, config)
            except HTTPError as error:
                if error.code == 404:
                    self.error_response(
                        502,
                        "Azure could not find this model deployment. Set AZURE_LUNA_DEPLOYMENT to an existing deployment name.",
                    )
                    return
                self.error_response(502, f"Azure model request failed with HTTP {error.code}.")
                return
            except (URLError, OSError, ValueError, json.JSONDecodeError):
                self.error_response(502, "Azure model request failed or returned invalid card content.")
                return
            self.respond(200, "application/json", json.dumps(content, ensure_ascii=False).encode("utf-8"))
            return

        if not config["AZURE_SPEECH_KEY"] or not config["AZURE_SPEECH_REGION"]:
            self.error_response(503, "Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in .env.")
            return
        try:
            request = build_request(text, random.choice(VOICES_BY_LANGUAGE[speech_language]), config["AZURE_SPEECH_REGION"], config["AZURE_SPEECH_KEY"])
            with urlopen(request, timeout=30) as response:
                audio = response.read()
            if not audio:
                raise ValueError("Empty audio response.")
        except (HTTPError, URLError, OSError, ValueError):
            self.error_response(502, "Azure Speech request failed. Check your key, region, and quota.")
            return
        self.respond(200, "audio/mpeg", audio)

    def log_message(self, format: str, *args: object) -> None:
        return


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 8766), SpeechHandler)
    print("mnemo speech service listening on http://127.0.0.1:8766", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()