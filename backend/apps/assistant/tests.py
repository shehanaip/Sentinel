import json
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from .services import (
    AssistantProviderError,
    AssistantUnavailable,
    complete_chat,
)
from .views import AssistantChatView


class AssistantServiceTests(SimpleTestCase):
    @override_settings(GROQ_API_KEY="")
    def test_missing_api_key_is_reported(self):
        with self.assertRaises(AssistantUnavailable):
            complete_chat(messages=[{"role": "user", "content": "Help"}], section="SEO")

    @override_settings(GROQ_API_KEY="test-key", GROQ_MODEL="test-model")
    def test_sends_bounded_context_and_returns_provider_reply(self):
        response_body = json.dumps({
            "choices": [{
                "message": {
                    "content": "### Start\n\n---\n\n- **First step**: use step-by-step checks and `DNS`.",
                },
            }],
        }).encode()
        response = BytesIO(response_body)
        with patch("apps.assistant.services.urlopen", return_value=response) as urlopen:
            answer = complete_chat(
                messages=[{"role": "user", "content": "What should I fix?"}],
                section="SEO foundations",
                context="missing_title",
            )

        request = urlopen.call_args.args[0]
        payload = json.loads(request.data)
        self.assertEqual(answer, "Start\n\nFirst step: use step-by-step checks and DNS.")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-key")
        self.assertEqual(request.get_header("User-agent"), "Sentinel/1.0")
        self.assertEqual(request.get_header("Accept"), "application/json")
        self.assertEqual(payload["model"], "test-model")
        self.assertIn("missing_title", payload["messages"][1]["content"])
        self.assertIn("avoid Markdown heading hashes", payload["messages"][0]["content"])

    @override_settings(GROQ_API_KEY="test-key")
    def test_provider_http_error_does_not_expose_provider_body(self):
        from urllib.error import HTTPError

        error = HTTPError("https://api.groq.com", 401, "unauthorized", {}, BytesIO(b"secret response"))
        with patch("apps.assistant.services.urlopen", side_effect=error):
            with self.assertRaises(AssistantProviderError) as raised:
                complete_chat(messages=[{"role": "user", "content": "Help"}], section="Overview")

        self.assertNotIn("secret response", str(raised.exception))

    @override_settings(GROQ_API_KEY="test-key")
    def test_provider_http_error_logs_safe_details_and_redacts_key(self):
        from urllib.error import HTTPError

        error_body = json.dumps({
            "error": {
                "type": "permission_error",
                "code": "model_access_denied",
                "message": "Access denied for key test-key",
            },
        }).encode()
        error = HTTPError("https://api.groq.com", 403, "forbidden", {}, BytesIO(error_body))
        with patch("apps.assistant.services.urlopen", side_effect=error):
            with self.assertLogs("apps.assistant.services", level="WARNING") as captured:
                with self.assertRaises(AssistantProviderError):
                    complete_chat(
                        messages=[{"role": "user", "content": "Help"}],
                        section="Overview",
                    )

        self.assertIn("permission_error", captured.output[0])
        self.assertIn("model_access_denied", captured.output[0])
        self.assertIn("[redacted]", captured.output[0])
        self.assertNotIn("test-key", captured.output[0])

    @override_settings(GROQ_API_KEY="test-key")
    def test_provider_http_error_logs_sanitized_non_json_body(self):
        from urllib.error import HTTPError

        error = HTTPError(
            "https://api.groq.com",
            403,
            "forbidden",
            {"Content-Type": "text/plain; charset=UTF-8"},
            BytesIO(b"Request blocked for test-key; contact support"),
        )
        with patch("apps.assistant.services.urlopen", side_effect=error):
            with self.assertLogs("apps.assistant.services", level="WARNING") as captured:
                with self.assertRaises(AssistantProviderError):
                    complete_chat(
                        messages=[{"role": "user", "content": "Help"}],
                        section="Overview",
                    )

        self.assertIn("content-type=text/plain; charset=UTF-8", captured.output[0])
        self.assertIn("'body_preview': 'Request blocked for [redacted]; contact support'", captured.output[0])
        self.assertNotIn("test-key", captured.output[0])


class AssistantChatViewTests(SimpleTestCase):
    def test_requires_authentication(self):
        request = APIRequestFactory().post(
            "/api/assistant/chat/",
            {"messages": [{"role": "user", "content": "Help"}], "section": "Overview"},
            format="json",
        )
        response = AssistantChatView.as_view()(request)
        self.assertIn(response.status_code, (401, 403))

    def test_rejects_non_user_final_message(self):
        request = APIRequestFactory().post(
            "/api/assistant/chat/",
            {
                "messages": [
                    {"role": "user", "content": "Help"},
                    {"role": "assistant", "content": "Sure"},
                ],
                "section": "Overview",
            },
            format="json",
        )
        force_authenticate(request, user=SimpleNamespace(is_authenticated=True, pk="test-user"))
        with patch.object(AssistantChatView, "throttle_classes", []):
            response = AssistantChatView.as_view()(request)
        self.assertEqual(response.status_code, 400)

    def test_rejects_conversation_over_message_limit(self):
        request = APIRequestFactory().post(
            "/api/assistant/chat/",
            {
                "messages": [{"role": "user", "content": "Help"}] * 11,
                "section": "Overview",
            },
            format="json",
        )
        force_authenticate(request, user=SimpleNamespace(is_authenticated=True, pk="test-user"))
        with patch.object(AssistantChatView, "throttle_classes", []):
            response = AssistantChatView.as_view()(request)
        self.assertEqual(response.status_code, 400)
