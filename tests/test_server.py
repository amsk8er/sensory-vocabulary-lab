import json
import os
import sys
import threading
import unittest
from io import BytesIO
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch


PROJECT = Path(__file__).resolve().parents[1]
os.environ["VOCAB_CONFIG_PATH"] = str(PROJECT / "tests" / ".missing-config")
os.environ["VOCAB_API_KEY_FILE"] = str(PROJECT / "tests" / ".missing-key")
sys.path.insert(0, str(PROJECT))

import server  # noqa: E402


class CoreTests(unittest.TestCase):
    def test_clean_words_deduplicates_and_limits(self):
        self.assertEqual(server.clean_words([" pour ", "POUR", "transfer"]), ["pour", "transfer"])
        with self.assertRaises(server.ServiceError):
            server.clean_words([])
        with self.assertRaises(server.ServiceError):
            server.clean_words(["bad<script>"])

    def test_demo_subset_is_ordered(self):
        pack = server.plan_wordpack(["transfer", "pour"], "PET", "")
        self.assertEqual([word["word"] for word in pack["words"]], ["transfer", "pour"])
        self.assertEqual(pack["source"], "demo")

    def test_unknown_word_requires_local_key(self):
        with self.assertRaises(server.ServiceError) as context:
            server.plan_wordpack(["wander"], "PET", "")
        self.assertEqual(context.exception.code, "api_key_missing")

    def test_image_prompt_has_visual_guardrails(self):
        prompt = server.build_image_prompt("pour", "A person tips a kettle.")
        self.assertIn("never render this as text", prompt)
        self.assertIn("do not imitate any named artist", prompt)
        self.assertIn("do not start from", prompt)

    def test_scene_director_preserves_reference_method(self):
        instructions = server.planner_instructions("PET")
        self.assertIn("0.5 秒", instructions)
        self.assertIn("物理动作／过程类", instructions)
        self.assertIn("USAGE_HOOK", instructions)
        self.assertIn("最低", instructions)
        self.assertIn("语义中心", instructions)

    def test_extract_responses_api_text(self):
        payload = {
            "output": [
                {"type": "message", "content": [{"type": "output_text", "text": "{\"ok\":true}"}]}
            ]
        }
        self.assertEqual(server.extract_response_text(payload), '{"ok":true}')

    def test_extract_chat_completions_text(self):
        payload = {"choices": [{"message": {"content": '{"ok":true}'}}]}
        self.assertEqual(server.extract_chat_text(payload), '{"ok":true}')

    def test_openrouter_defaults_and_gpt_image_payload(self):
        self.assertEqual(server.provider(), "openrouter")
        self.assertEqual(server.image_endpoint(), "images")
        payload = server.image_request_payload("draw rain")
        self.assertEqual(payload["model"], "openai/gpt-image-2")
        self.assertEqual(payload["aspect_ratio"], "3:2")
        self.assertEqual(payload["quality"], "medium")
        self.assertNotIn("size", payload)

    def test_openrouter_banana_payload_pins_working_provider(self):
        previous = os.environ.get("VOCAB_IMAGE_MODEL")
        os.environ["VOCAB_IMAGE_MODEL"] = "google/gemini-3.1-flash-image"
        try:
            payload = server.image_request_payload("draw rain")
        finally:
            if previous is None:
                os.environ.pop("VOCAB_IMAGE_MODEL", None)
            else:
                os.environ["VOCAB_IMAGE_MODEL"] = previous
        self.assertEqual(payload["resolution"], "1K")
        self.assertEqual(payload["provider"]["only"], ["google-vertex/global"])
        self.assertFalse(payload["provider"]["allow_fallbacks"])
        self.assertNotIn("quality", payload)

    def test_provider_terms_error_is_actionable_and_not_retryable(self):
        body = json.dumps(
            {
                "error": {
                    "code": 403,
                    "message": (
                        "The request is prohibited due to a violation of "
                        "provider Terms Of Service."
                    ),
                }
            }
        ).encode()
        upstream_error = HTTPError(
            "https://openrouter.ai/api/v1/images",
            403,
            "Forbidden",
            {},
            BytesIO(body),
        )
        with patch.object(server, "urlopen", side_effect=upstream_error):
            with self.assertRaises(server.ServiceError) as context:
                server.openai_request(
                    "images",
                    {"model": "openai/gpt-image-2", "prompt": "A red circle."},
                    "test-key",
                    timeout=1,
                )
        self.assertEqual(context.exception.status, 503)
        self.assertEqual(context.exception.code, "provider_terms_restricted")
        self.assertFalse(context.exception.details["retryable"])

    def test_normalize_plan_restores_requested_order(self):
        scene = {"captionCn": "场景", "imagePrompt": "A visible action.", "usageHookCn": "用法"}
        plan = {
            "title": "test",
            "words": [
                {
                    "word": "transfer",
                    "pos": "verb",
                    "phonetic": "/x/",
                    "coreSenseCn": "transfer-core",
                    "sensoryPromptCn": "问",
                    "feelingChips": ["a", "b", "c"],
                    "exampleEn": "Example.",
                    "exampleZh": "例句。",
                    "scenes": [scene, scene],
                },
                {
                    "word": "pour",
                    "pos": "verb",
                    "phonetic": "/x/",
                    "coreSenseCn": "pour-core",
                    "sensoryPromptCn": "问",
                    "feelingChips": ["a", "b", "c"],
                    "exampleEn": "Example.",
                    "exampleZh": "例句。",
                    "scenes": [scene, scene],
                },
            ],
        }
        normalized = server.normalize_plan(plan, ["pour", "transfer"], "PET")
        self.assertEqual([item["word"] for item in normalized["words"]], ["pour", "transfer"])
        self.assertEqual(normalized["words"][0]["coreSenseCn"], "pour-core")


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.VocabRequestHandler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=2)

    def get_json(self, path):
        with urlopen(f"http://127.0.0.1:{self.port}{path}", timeout=3) as response:
            return json.loads(response.read().decode("utf-8"))

    def post_json(self, path, payload):
        request = Request(
            f"http://127.0.0.1:{self.port}{path}",
            method="POST",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        with urlopen(request, timeout=3) as response:
            return json.loads(response.read().decode("utf-8"))

    def test_health_and_demo(self):
        health = self.get_json("/api/health")
        self.assertEqual(health["status"], "ok")
        self.assertEqual(health["provider"], "openrouter")
        self.assertEqual(health["credentialSource"], "missing")
        self.assertEqual(health["textModel"], "qwen/qwen3.7-plus")
        self.assertIn(health["mode"], {"demo", "live"})
        demo = self.get_json("/api/demo")
        self.assertEqual(len(demo["words"]), 3)

    def test_demo_image_route(self):
        result = self.post_json(
            "/api/generate-image",
            {
                "word": "pour",
                "sceneId": "pour-kettle",
                "imagePrompt": "A person tips a kettle.",
            },
        )
        self.assertEqual(result["source"], "demo")
        self.assertTrue(result["image"].endswith("pour.png"))

    def test_bad_request_is_structured(self):
        request = Request(
            f"http://127.0.0.1:{self.port}/api/plan",
            method="POST",
            data=b"{}",
            headers={"Content-Type": "application/json"},
        )
        with self.assertRaises(HTTPError) as context:
            urlopen(request, timeout=3)
        body = json.loads(context.exception.read().decode("utf-8"))
        self.assertEqual(body["error"]["code"], "invalid_words")


if __name__ == "__main__":
    unittest.main()
