from rest_framework import serializers


class ChatMessageSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=("user", "assistant"))
    content = serializers.CharField(max_length=4000, allow_blank=False, trim_whitespace=False)


class AssistantChatSerializer(serializers.Serializer):
    messages = ChatMessageSerializer(many=True, allow_empty=False, max_length=10)
    section = serializers.CharField(max_length=80)
    context = serializers.CharField(max_length=6000, allow_blank=True, required=False)
    language = serializers.ChoiceField(choices=("en", "bn"), default="en")

    def validate_messages(self, messages):
        if messages[-1]["role"] != "user":
            raise serializers.ValidationError("The latest message must be from the user.")
        return messages
