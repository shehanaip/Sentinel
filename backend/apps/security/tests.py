from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase

from apps.websites.models import Website
from .models import SecurityAudit
from .services import run_security_audit


class SecurityAlertIntegrationTests(SimpleTestCase):
    def test_domain_audit_compares_previous_success_and_notifies(self):
        website = SimpleNamespace(
            verification_status=Website.VerificationStatus.VERIFIED,
            domain="example.test",
        )
        previous = SimpleNamespace(checks=[{"code": "spf", "status": "missing"}])
        audit = SimpleNamespace(status=SecurityAudit.Status.COMPLETE, checks=[])
        history = MagicMock()
        history.order_by.return_value = history
        history.first.return_value = previous

        with (
            patch("apps.security.services.SecurityAudit.objects.filter", return_value=history) as filter_audits,
            patch("apps.security.services._run_domain_security_audit", return_value=audit),
            patch("apps.security.services.notify_new_security_findings") as notify,
        ):
            result = run_security_audit(website, audit_type=SecurityAudit.AuditType.DOMAIN)

        self.assertIs(result, audit)
        filter_audits.assert_called_once_with(
            website=website,
            audit_type=SecurityAudit.AuditType.DOMAIN,
            status=SecurityAudit.Status.COMPLETE,
        )
        notify.assert_called_once_with(audit=audit, previous_audit=previous)
