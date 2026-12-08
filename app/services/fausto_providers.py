"""Transcripción e interpretación por HTTPS en OpenAI y Groq."""

import base64
import json
import logging
import secrets
import ssl
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import certifi

from app.errors import ApiError

logger = logging.getLogger(__name__)


def strict_schema(schema):
    if isinstance(schema, list):
        return [strict_schema(item) for item in schema]
    if not isinstance(schema, dict):
        return schema
    cleaned = {key: strict_schema(value) for key, value in schema.items()
               if key not in ("default", "title")}
    if "properties" in schema:
        cleaned["required"] = list(schema["properties"])
        cleaned["additionalProperties"] = False
    return cleaned


class TranscribeThenInterpret:
    def __init__(self, provider, settings, schema):
        self.openai = provider == "openai"
        self.settings = settings
        self.schema = schema
        self.output = {"name": "interpretacion", "strict": True,
                       "schema": strict_schema(schema.model_json_schema())}
        self.name = "OpenAI" if self.openai else "Groq"
        self.base = "https://api.openai.com/v1" if self.openai else "https://api.groq.com/openai/v1"

    @property
    def key(self):
        return self.settings.openai_api_key if self.openai else self.settings.groq_api_key

    def request(self, path, body, *, content_type="application/json", timeout=10):
        if content_type == "application/json":
            body = json.dumps(body).encode()
        request = Request(self.base + path, data=body, headers={
            "Authorization": "Bearer " + self.key.get_secret_value(),
            "Content-Type": content_type,
        })
        try:
            with urlopen(request, timeout=timeout,
                         context=ssl.create_default_context(cafile=certifi.where())) as response:
                return json.load(response)
        except HTTPError as error:
            with error:
                try:
                    code = json.loads(error.read(4096)).get("error", {}).get("code")
                except (ValueError, AttributeError):
                    code = None
            logger.warning("%s rechazó %s (HTTP %s).", self.name, path, error.code)
            if error.code == 429:
                message = ("El proyecto de OpenAI no tiene saldo disponible." if code in
                           ("credit_balance_exhausted", "insufficient_quota") else f"{self.name} alcanzó su cuota.")
                raise ApiError(429, message) from None
            if error.code in (401, 403, 404):
                raise ApiError(424, f"Revisa la clave y los modelos configurados de {self.name}.") from None
            raise ApiError(502, f"{self.name} rechazó la solicitud. Intenta con otra grabación o usa texto.") from None
        except (URLError, TimeoutError) as error:
            if isinstance(error, TimeoutError) or isinstance(getattr(error, "reason", None), TimeoutError):
                raise ApiError(504, f"{self.name} tardó demasiado en responder.") from None
            raise ApiError(502, f"No se pudo contactar a {self.name}.") from None
        except ValueError:
            raise ApiError(502, f"{self.name} devolvió una respuesta ilegible.") from None

    def transcribe(self, source):
        boundary = secrets.token_hex(24)
        fields = {"model": self.settings.openai_stt_model if self.openai else self.settings.groq_stt_model,
                  "response_format": "json"}
        if not self.openai:
            fields.update(language="es", temperature="0")
        parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
                 for name, value in fields.items()]
        extension = source.mime.split("/")[1]
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="voz.{extension}"\r\n'
                     f'Content-Type: {source.mime}\r\n\r\n'.encode())
        parts.extend([base64.b64decode(source.audio), f"\r\n--{boundary}--\r\n".encode()])
        response = self.request("/audio/transcriptions", b"".join(parts),
                                content_type="multipart/form-data; boundary=" + boundary, timeout=14)
        return response["text"].strip()[:501]

    def interpret(self, source, instructions, fixed):
        try:
            transcript = self.transcribe(source) if source.audio else ""
            message = transcript if source.audio else source.texto
            if not message or len(message) > 500:
                return self.schema(respuesta="No se reconoció una instrucción breve. Vuelve a grabar.",
                                   transcripcion="", pasos=[])
            if (direct := fixed(message, transcripcion=transcript)) is not None:
                return direct
            if self.openai:
                response = self.request("/responses", {
                    "model": self.settings.openai_model, "instructions": instructions, "input": message,
                    "reasoning": {"effort": "none"}, "store": False, "max_output_tokens": 1000,
                    "text": {"format": {"type": "json_schema", **self.output}},
                })
                if response["status"] != "completed":
                    raise ValueError("Respuesta incompleta")
                content = next(item["text"] for output in response["output"] if output["type"] == "message"
                               for item in output["content"] if item["type"] == "output_text")
            else:
                response = self.request("/chat/completions", {
                    "model": self.settings.groq_chat_model, "reasoning_effort": "low", "temperature": 0,
                    "max_completion_tokens": 1200,
                    "messages": [{"role": "system", "content": instructions},
                                 {"role": "user", "content": message}],
                    "response_format": {"type": "json_schema", "json_schema": self.output},
                })
                choice = response["choices"][0]
                if choice.get("finish_reason") != "stop":
                    raise ValueError("Respuesta incompleta")
                content = choice["message"]["content"]
            return self.schema.model_validate_json(content).model_copy(update={"transcripcion": transcript})
        except (ValueError, KeyError, IndexError, AttributeError, TypeError, StopIteration):
            raise ApiError(502, f"{self.name} no devolvió una interpretación válida.") from None
