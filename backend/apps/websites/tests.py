from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory

from .models import Website
from .services import _has_verification_txt, verification_record
from .views import WebsiteCreateThrottle, WebsiteListCreateView


class WebsiteListCreateThrottleTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()

    def test_list_requests_are_not_counted_against_creation_limit(self):
        view = WebsiteListCreateView()
        view.request = self.factory.get("/api/websites/")

        self.assertEqual(view.get_throttles(), [])

    def test_creation_requests_remain_throttled(self):
        view = WebsiteListCreateView()
        view.request = self.factory.post("/api/websites/")

        throttles = view.get_throttles()
        self.assertEqual(len(throttles), 1)
        self.assertIsInstance(throttles[0], WebsiteCreateThrottle)


class WebsiteVerificationDnsTests(SimpleTestCase):
    def setUp(self):
        self.website = SimpleNamespace(
            domain="www.landsaleproperty.com",
            verification_status=Website.VerificationStatus.PENDING,
            verification_token="token-value",
        )

    def test_record_and_lookup_use_each_sites_domain(self):
        domains = [
            "example.com",
            "shop.example.co.uk",
            "www.landsaleproperty.com",
            "another-site.org",
        ]

        for domain in domains:
            with self.subTest(domain=domain):
                website = SimpleNamespace(
                    domain=domain,
                    verification_status=Website.VerificationStatus.PENDING,
                    verification_token=f"token-for-{domain}",
                )
                record = verification_record(website)
                expected_name = f"_sentinel-verification.{domain}"

                self.assertEqual(record["name"], expected_name)

                with patch("apps.websites.services.dns.resolver.Resolver") as resolver_factory:
                    resolver = resolver_factory.return_value
                    resolver.resolve.return_value = [
                        SimpleNamespace(
                            strings=(f"sentinel-verification={website.verification_token}".encode(),)
                        )
                    ]

                    self.assertTrue(_has_verification_txt(website))

                resolver.resolve.assert_called_once_with(
                    f"{expected_name}.",
                    "TXT",
                    lifetime=4,
                    search=False,
                )

    def test_different_txt_value_does_not_verify_website(self):
        with patch("apps.websites.services.dns.resolver.Resolver") as resolver_factory:
            resolver_factory.return_value.resolve.return_value = [
                SimpleNamespace(strings=(b"sentinel-verification=another-token",))
            ]

            self.assertFalse(_has_verification_txt(self.website))
