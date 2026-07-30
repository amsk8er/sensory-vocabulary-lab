import json
import os
import sys
import threading
import unittest
from io import BytesIO
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any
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
        lower_prompt = prompt.lower()
        self.assertIn("never render this as text", lower_prompt)
        self.assertIn("do not imitate or reference any named artist", lower_prompt)
        self.assertIn("do not default to", lower_prompt)
        self.assertIn("at most one surreal premise", lower_prompt)
        self.assertNotIn("the far side", lower_prompt)
        self.assertNotIn("gary larson", lower_prompt)

    def test_frontend_assets_and_api_are_subpath_compatible(self):
        html = (PROJECT / "index.html").read_text(encoding="utf-8")
        javascript = (PROJECT / "app.js").read_text(encoding="utf-8")
        self.assertIn('href="styles.css"', html)
        self.assertIn('src="app.js"', html)
        self.assertIn("const APP_BASE_PATH", javascript)
        self.assertIn("fetch(appPath(path)", javascript)
        self.assertIn("return appPath(url)", javascript)
        self.assertIn('"/api/packs"', javascript)
        self.assertIn('"/api/access"', javascript)
        self.assertIn("regenerate-entry", javascript)
        self.assertIn("sensory-vocab-imported-v1", javascript)

    def test_scene_director_preserves_reference_method(self):
        instructions = server.planner_instructions("PET")
        self.assertIn("0.5 秒", instructions)
        self.assertIn("物理动作／过程", instructions)
        self.assertIn("USAGE_HOOK", instructions)
        self.assertIn("最低", instructions)
        self.assertIn("语义中心", instructions)

    def test_scene_director_uses_comic_reasoning_not_exaggeration_filter(self):
        instructions = server.planner_instructions("PET")
        self.assertIn("漫画感”是一种选场景的思维方式", instructions)
        self.assertIn("最好笑、最戏剧化", instructions)
        self.assertIn("语义闸门", instructions)
        self.assertIn("最多使用一种", instructions)
        self.assertIn("情绪只有在词义本身", instructions)
        self.assertIn("如果普通现实场景本身就是最快答案，不要强造荒诞", instructions)

    def test_nonhuman_process_and_pour_have_minimum_sufficient_scene(self):
        instructions = server.planner_instructions("PET")
        self.assertIn("不要先设定“谁在做动作”", instructions)
        self.assertIn("自然力、物体、动物、空间关系或状态变化", instructions)
        self.assertIn("天空中一只翻扣的巨盆", instructions)
        self.assertIn("杯子、碗、接收者或惊慌的人", instructions)
        self.assertIn("不要为了闭合构图强行增加接收者、容器", instructions)

    def test_visual_style_is_original_deadpan_single_panel(self):
        style = server.load_style_prompt()
        lower_style = style.lower()
        self.assertIn("original single-panel absurdist editorial cartoon", lower_style)
        self.assertIn("calm internal logic", lower_style)
        self.assertIn("do not manufacture comedy through screaming faces", lower_style)
        self.assertIn("do not exaggerate merely to look comic", lower_style)
        self.assertIn("people are optional", lower_style)
        self.assertNotIn("the far side", lower_style)
        self.assertNotIn("gary larson", lower_style)

    def test_new_style_version_separates_old_image_cache(self):
        self.assertEqual(server.STYLE_VERSION, "embodied-deadpan-v2")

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

    def test_aigocode_defaults_and_gpt_image_payload(self):
        self.assertEqual(server.provider(), "aigocode")
        self.assertEqual(server.api_base(), "https://api.aigocode.com/v1")
        self.assertEqual(server.text_model(), "gpt-5.4")
        self.assertEqual(server.image_model(), "gpt-image-2")
        self.assertEqual(server.image_endpoint(), "images/generations")
        payload = server.image_request_payload("draw rain")
        self.assertEqual(payload["model"], "gpt-image-2")
        self.assertEqual(payload["size"], "1536x1024")
        self.assertEqual(payload["quality"], "medium")

    def test_aigocode_key_is_server_side(self):
        with (
            patch.dict(
                os.environ,
                {
                    "AIGOCODE_API_KEY": "aigocode-test-token",
                    "VOCAB_CONFIG_PATH": str(PROJECT / "tests" / ".missing-config"),
                },
                clear=True,
            ),
            patch.object(server, "load_local_config", return_value={}),
        ):
            self.assertEqual(server.api_key(), "aigocode-test-token")
            self.assertEqual(server.credential_source(), "AIGOCODE_API_KEY")

    def test_openrouter_banana_payload_pins_working_provider(self):
        with (
            patch.dict(
                os.environ,
                {
                    "VOCAB_PROVIDER": "openrouter",
                    "VOCAB_IMAGE_MODEL": "google/gemini-3.1-flash-image",
                },
                clear=True,
            ),
            patch.object(server, "load_local_config", return_value={}),
        ):
            payload = server.image_request_payload("draw rain")
        self.assertEqual(payload["resolution"], "1K")
        self.assertEqual(payload["provider"]["only"], ["google-vertex/global"])
        self.assertFalse(payload["provider"]["allow_fallbacks"])
        self.assertNotIn("quality", payload)

    def test_aigocode_requests_use_compatible_user_agent(self):
        captured = {}

        class FakeResponse:
            headers = {}

            def __enter__(self):
                return self

            def __exit__(self, *_):
                return False

            def read(self):
                return b"{}"

        def fake_urlopen(request, *, timeout):
            captured["headers"] = dict(request.header_items())
            captured["timeout"] = timeout
            return FakeResponse()

        with (
            patch.dict(os.environ, {"VOCAB_PROVIDER": "aigocode"}, clear=True),
            patch.object(server, "load_local_config", return_value={}),
            patch.object(server, "urlopen", side_effect=fake_urlopen),
        ):
            server.openai_request("models/test", {"ok": True}, "test-key", timeout=3)
        normalized = {key.casefold(): value for key, value in captured["headers"].items()}
        self.assertEqual(normalized["user-agent"], "SensoryVocabularyLab/2.0")
        self.assertEqual(normalized["accept"], "application/json")
        self.assertEqual(captured["timeout"], 3)

    def test_ai_builder_token_selects_platform_models_and_payload(self):
        with (
            patch.dict(
                os.environ,
                {
                    "AI_BUILDER_TOKEN": "space-token",
                    "VOCAB_CONFIG_PATH": str(PROJECT / "tests" / ".missing-config"),
                },
                clear=True,
            ),
            patch.object(server, "load_local_config", return_value={}),
        ):
            self.assertEqual(server.provider(), "ai_builder")
            self.assertEqual(
                server.api_base(), "https://space.ai-builders.com/backend/v1"
            )
            self.assertEqual(server.api_key(), "space-token")
            self.assertEqual(server.credential_source(), "AI_BUILDER_TOKEN")
            self.assertEqual(server.text_model(), "gpt-5")
            self.assertEqual(server.image_model(), "gpt-image-1.5")
            self.assertEqual(server.image_endpoint(), "images/generations")
            payload = server.image_request_payload("draw rain")
        self.assertEqual(payload["model"], "gpt-image-1.5")
        self.assertEqual(payload["size"], "1536x1024")
        self.assertEqual(payload["quality"], "medium")
        self.assertNotIn("response_format", payload)
        self.assertEqual(payload["output_format"], "png")

    def test_ai_builder_banana_uses_minimal_compatible_payload(self):
        with (
            patch.dict(
                os.environ,
                {
                    "AI_BUILDER_TOKEN": "space-token",
                    "VOCAB_PROVIDER": "ai_builder",
                    "VOCAB_IMAGE_MODEL": "gemini-2.5-flash-image",
                },
                clear=True,
            ),
            patch.object(server, "load_local_config", return_value={}),
        ):
            payload = server.image_request_payload("draw rain")
        self.assertEqual(
            payload,
            {
                "model": "gemini-2.5-flash-image",
                "prompt": "draw rain",
                "n": 1,
            },
        )

    def test_explicit_provider_can_override_ai_builder_auto_detection(self):
        with (
            patch.dict(
                os.environ,
                {
                    "AI_BUILDER_TOKEN": "space-token",
                    "VOCAB_PROVIDER": "openrouter",
                    "OPENROUTER_API_KEY": "openrouter-token",
                },
                clear=True,
            ),
            patch.object(server, "load_local_config", return_value={}),
        ):
            self.assertEqual(server.provider(), "openrouter")
            self.assertEqual(server.api_key(), "openrouter-token")
            self.assertEqual(server.text_model(), "qwen/qwen3.7-plus")
            self.assertEqual(server.image_model(), "openai/gpt-image-2")

    def test_ai_builder_planner_uses_documented_json_mode(self):
        model_output = {
            "title": "pour",
            "words": [
                {
                    "word": "pour",
                    "pos": "verb",
                    "phonetic": "/pɔːr/",
                    "coreSenseCn": "倾倒",
                    "sensoryPromptCn": "什么东西成股落下？",
                    "feelingChips": ["向下", "连续", "成股"],
                    "exampleEn": "Rain poured down.",
                    "exampleZh": "大雨倾盆而下。",
                    "scenes": [
                        {
                            "captionCn": "倾盆雨",
                            "imagePrompt": "A solid sheet of rain falls downward.",
                            "usageHookCn": "成股向下。",
                        },
                        {
                            "captionCn": "倾倒颜料",
                            "imagePrompt": "Paint flows from a tipped bucket.",
                            "usageHookCn": "液体连续流出。",
                        },
                    ],
                }
            ],
        }
        captured: dict[str, Any] = {}

        def fake_request(endpoint, payload, key, *, timeout):
            captured.update(
                endpoint=endpoint,
                payload=payload,
                key=key,
                timeout=timeout,
            )
            return {
                "choices": [{"message": {"content": json.dumps(model_output)}}]
            }, None

        with (
            patch.dict(os.environ, {"AI_BUILDER_TOKEN": "space-token"}, clear=True),
            patch.object(server, "load_local_config", return_value={}),
            patch.object(server, "openai_request", side_effect=fake_request),
        ):
            pack = server.plan_wordpack(["pour"], "PET", server.api_key())
        self.assertEqual(captured["endpoint"], "chat/completions")
        self.assertEqual(captured["payload"]["model"], "gpt-5")
        self.assertEqual(
            captured["payload"]["response_format"], {"type": "json_object"}
        )
        self.assertIn("JSON Schema", captured["payload"]["messages"][0]["content"])
        self.assertEqual(pack["words"][0]["word"], "pour")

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
        self.assertEqual(health["provider"], "aigocode")
        self.assertEqual(health["credentialSource"], "missing")
        self.assertEqual(health["textModel"], "gpt-5.4")
        self.assertEqual(health["imageModel"], "gpt-image-2")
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
