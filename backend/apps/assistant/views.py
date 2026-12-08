from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .serializers import AssistantChatSerializer
from .services import AssistantProviderError, AssistantUnavailable, complete_chat


class AssistantChatThrottle(UserRateThrottle):
    scope = "assistant_chat"

    def get_rate(self):
        return "20/hour"


@method_decorator(csrf_protect, name="dispatch")
class AssistantChatView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [AssistantChatThrottle]

    def post(self, request):
        serializer = AssistantChatSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            answer = complete_chat(**serializer.validated_data)
        except AssistantUnavailable as exc:
            return Response({"detail": str(exc)}, status=503)
        except AssistantProviderError as exc:
            return Response({"detail": str(exc)}, status=502)
        return Response({"reply": answer})
