from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.http import Http404
from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory

from apps.websites.models import Website
from .views import UptimeHistoryView


class UptimeHistoryViewTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.user = SimpleNamespace(is_authenticated=True)
        self.view = UptimeHistoryView()

    def _request(self, website_id):
        request = self.view.initialize_request(
            self.factory.get("/api/monitoring/checks/", {"website_id": website_id, "limit": 100})
        )
        request.user = self.user
        return request

    def test_history_filter_is_scoped_to_the_requesting_owner(self):
        website = SimpleNamespace(id="site-1")
        queryset = MagicMock()
        queryset.order_by.return_value = queryset
        queryset.__getitem__.return_value = []

        with (
            patch("apps.monitoring.views.get_object_or_404", return_value=website) as get_website,
            patch("apps.monitoring.views.UptimeCheck.objects.filter", return_value=queryset) as filter_checks,
            patch("apps.monitoring.views.UptimeCheckSerializer") as serializer,
        ):
            serializer.return_value.data = []
            response = self.view.get(self._request("site-1"))

        get_website.assert_called_once_with(Website, pk="site-1", owner=self.user)
        filter_checks.assert_called_once_with(website=website)
        self.assertEqual(response.data, [])

    def test_history_does_not_query_checks_for_unowned_site(self):
        with (
            patch("apps.monitoring.views.get_object_or_404", side_effect=Http404) as get_website,
            patch("apps.monitoring.views.UptimeCheck.objects.filter") as filter_checks,
        ):
            with self.assertRaises(Http404):
                self.view.get(self._request("other-user-site"))

        get_website.assert_called_once_with(Website, pk="other-user-site", owner=self.user)
        filter_checks.assert_not_called()
