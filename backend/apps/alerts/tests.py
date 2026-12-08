from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from .services import notify_new_security_findings, notify_uptime_transition


@override_settings(EMAIL_HOST="smtp.example.test", DEFAULT_FROM_EMAIL="alerts@example.test")
class AlertEmailTests(SimpleTestCase):
    def setUp(self):
        self.user = SimpleNamespace(email="owner@example.test", notify_uptime=True, notify_security=True)

    @patch("apps.alerts.services.send_mail", return_value=1)
    def test_uptime_alerts_only_send_on_down_and_recovery_transitions(self, send_mail):
        notify_uptime_transition(
            user=self.user, domain="example.test", previous_status="up", current_status="down",
            error_category="timeout",
        )
        notify_uptime_transition(
            user=self.user, domain="example.test", previous_status="down", current_status="down",
            error_category="timeout",
        )
        notify_uptime_transition(
            user=self.user, domain="example.test", previous_status="down", current_status="up",
        )

        self.assertEqual(send_mail.call_count, 2)
        self.assertIn("is down", send_mail.call_args_list[0].kwargs["subject"])
        self.assertIn("has recovered", send_mail.call_args_list[1].kwargs["subject"])

    @patch("apps.alerts.services.send_mail", return_value=1)
    def test_security_email_contains_only_new_nonpassing_findings(self, send_mail):
        website = SimpleNamespace(domain="example.test", owner=self.user)
        previous = SimpleNamespace(checks=[{"code": "csp", "status": "missing"}])
        audit = SimpleNamespace(
            website=website,
            status="complete",
            checks=[
                {"code": "csp", "label": "Content Security Policy", "status": "missing", "recommendation": "Add a policy."},
                {"code": "dmarc", "label": "DMARC", "status": "warning", "recommendation": "Review the policy."},
            ],
        )

        notify_new_security_findings(audit=audit, previous_audit=previous)

        self.assertEqual(send_mail.call_count, 1)
        self.assertIn("DMARC", send_mail.call_args.kwargs["message"])
        self.assertNotIn("Content Security Policy", send_mail.call_args.kwargs["message"])

    @patch("apps.alerts.services.send_mail", return_value=1)
    def test_existing_security_findings_do_not_send_repeat_email(self, send_mail):
        website = SimpleNamespace(domain="example.test", owner=self.user)
        checks = [{"code": "csp", "status": "missing", "recommendation": "Add a policy."}]
        audit = SimpleNamespace(website=website, status="complete", checks=checks)
        previous = SimpleNamespace(checks=checks)

        notify_new_security_findings(audit=audit, previous_audit=previous)

        send_mail.assert_not_called()

    @patch("apps.alerts.services.send_mail", return_value=1)
    def test_disabled_preferences_suppress_alert_emails(self, send_mail):
        self.user.notify_uptime = False
        self.user.notify_security = False
        website = SimpleNamespace(domain="example.test", owner=self.user)
        audit = SimpleNamespace(
            website=website,
            status="complete",
            checks=[{"code": "csp", "status": "missing", "recommendation": "Add a policy."}],
        )

        notify_uptime_transition(
            user=self.user, domain="example.test", previous_status="up", current_status="down",
        )
        notify_new_security_findings(audit=audit, previous_audit=None)

        send_mail.assert_not_called()
