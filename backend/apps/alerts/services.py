import logging
import smtplib

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger(__name__)

ACTIONABLE_SECURITY_STATUSES = {"missing", "warning"}


def _send_email_alert(user, subject, message):
    if not user.email:
        logger.warning("Alert email skipped because the account has no email address.")
        return
    if not settings.EMAIL_HOST or not settings.DEFAULT_FROM_EMAIL:
        logger.warning("Alert email skipped because SMTP is not configured.")
        return

    try:
        sent = send_mail(
            subject=subject,
            message=message,
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[user.email],
            fail_silently=False,
        )
    except (OSError, smtplib.SMTPException, TimeoutError) as exc:
        logger.warning("Alert email delivery failed (%s).", type(exc).__name__)
        return
    if sent != 1:
        logger.warning("Alert email delivery returned no accepted messages.")


def notify_uptime_transition(*, user, domain, previous_status, current_status, error_category="", http_status=None):
    if not user.notify_uptime:
        return

    if current_status == "down" and previous_status != "down":
        detail = f" Check result: HTTP {http_status}." if http_status else f" Check result: {error_category or 'site unavailable'}."
        _send_email_alert(
            user,
            f"Sentinel alert: {domain} is down",
            f"Sentinel detected that {domain} is down.{detail}\n\nYou will receive another alert if the site recovers.",
        )
    elif current_status == "up" and previous_status == "down":
        _send_email_alert(
            user,
            f"Sentinel update: {domain} has recovered",
            f"Sentinel detected that {domain} is responding again.",
        )


def notify_new_security_findings(*, audit, previous_audit):
    user = audit.website.owner
    if not user.notify_security or audit.status != "complete":
        return

    previous_statuses = {
        check.get("code"): check.get("status")
        for check in (previous_audit.checks if previous_audit else [])
        if check.get("code")
    }
    new_findings = [
        check for check in audit.checks
        if check.get("status") in ACTIONABLE_SECURITY_STATUSES
        and previous_statuses.get(check.get("code")) not in ACTIONABLE_SECURITY_STATUSES
    ]
    if not new_findings:
        return

    findings = "\n".join(
        f"- {check.get('label', check.get('code', 'Finding'))}: {check.get('recommendation') or check.get('message', '')}"
        for check in new_findings
    )
    _send_email_alert(
        user,
        f"Sentinel security finding: {audit.website.domain}",
        f"Sentinel found new security or domain configuration findings for {audit.website.domain}:\n\n{findings}\n\nReview the complete results in your Sentinel workspace. These checks are informational and are not a security certification.",
    )
