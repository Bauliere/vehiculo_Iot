import base64
import io
import json
import unittest
import wave
from unittest.mock import Mock, patch
from urllib.error import HTTPError

from app.config import Settings
from app.errors import ApiError
from app.main import create_app
from fastapi.testclient import TestClient
from app.services.fausto_service import FaustoInput, GeminiInterpreter


def audio_source():
    recording = io.BytesIO()
    with wave.open(recording, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        wav.writeframes(b"\xf4\x01\x0c\xfe" * 2000)
    return FaustoInput(audio=base64.b64encode(recording.getvalue()).decode(), mime="audio/wav")


def provider_answer(*, transcript):
    plan = {"respuesta": "Voy a avanzar.", "transcripcion": transcript,
            "pasos": [{"comando": "AVANZAR", "duracion_ms": 500}], "cambio_catalogo": None}
    return io.StringIO(json.dumps({"candidates": [{"finishReason": "STOP",
                                                  "content": {"parts": [{"text": json.dumps(plan)}]}}]}))


class FaustoVoiceTests(unittest.TestCase):
    def setUp(self):
        self.interpreter = GeminiInterpreter(Settings(_env_file=None, gemini_api_key="solo-pruebas"))

    def test_wav_is_sent_inline_with_voice_timeout_and_transcript(self):
        source = audio_source()
        with patch("app.services.fausto_service.urlopen", return_value=provider_answer(transcript="Avanza")) as mock:
            result = self.interpreter.interpret(source)
        args, kwargs = mock.call_args
        body = json.loads(args[0].data)
        self.assertEqual(body["contents"][0]["parts"][1]["inlineData"], {
            "mimeType": "audio/wav", "data": source.audio,
        })
        self.assertEqual(kwargs["timeout"], 24)
        self.assertEqual(result.transcripcion, "Avanza")
        self.assertEqual(result.pasos[0].comando, "AVANZAR")

    def test_audio_without_transcription_cannot_generate_a_plan(self):
        with patch("app.services.fausto_service.urlopen", return_value=provider_answer(transcript="")):
            result = self.interpreter.interpret(audio_source())
        self.assertEqual(result.pasos, [])
        self.assertIsNone(result.cambio_catalogo)

    def test_audio_rejection_and_timeout_are_distinct(self):
        failure = HTTPError("https://example.test", 415, "unsupported", {}, None)
        with patch("app.services.fausto_service.urlopen", side_effect=failure):
            with self.assertRaisesRegex(ApiError, "rechazó la grabación") as rejected:
                self.interpreter.interpret(audio_source())
        self.assertEqual(rejected.exception.status_code, 502)
        with patch("app.services.fausto_service.urlopen", side_effect=TimeoutError):
            with self.assertRaisesRegex(ApiError, "tardó demasiado") as timeout:
                self.interpreter.interpret(audio_source())
        self.assertEqual(timeout.exception.status_code, 504)

    def test_practice_returns_only_a_simulation_proposal_with_catalog_code(self):
        app = create_app(Settings(_env_file=None, api_control_key="c" * 40,
                                  api_admin_key="a" * 40, gemini_api_key="fake"))
        runtime = app.state.runtime
        catalog = [
            {"nombre": "GIRAR_DERECHA", "codigo": 41, "activo": 1},
            {"nombre": "RETROCEDER", "codigo": 22, "activo": 1},
            {"nombre": "AVANZAR", "codigo": 1, "activo": 1},
        ]
        runtime.catalog.commands = Mock(return_value=catalog)
        runtime.fausto.gemini.interpret = Mock()
        with TestClient(app) as client:
            path = "/vehiculos/1/fausto/interpretar"
            headers = {"X-API-Key": "c" * 40}
            phrases = [
                ("A ver, este… hazte un poquito a la derecha", "41"),
                ("Haz lo contrario de ir hacia delante", "22"),
                ("Avanza y luego gira a la derecha", None),
                ("Avanza 2 segundos", None),
            ]
            for phrase, code in phrases:
                with self.subTest(phrase=phrase):
                    response = client.post(path, headers=headers, json={"texto": phrase, "practica": True})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.json()["codigo"], code)
                    self.assertEqual(response.json()["valido"], code is not None)
                    self.assertNotIn("plan_id", response.json())
            self.assertEqual(runtime.fausto.plans, {})
        runtime.fausto.gemini.interpret.assert_not_called()

    def test_practice_voice_requires_bounded_wav_before_provider(self):
        app = create_app(Settings(_env_file=None, api_control_key="c" * 40,
                                  api_admin_key="a" * 40, gemini_api_key="fake"))
        runtime = app.state.runtime
        with TestClient(app) as client, patch("app.services.fausto_service.urlopen",
                                               return_value=provider_answer(transcript="No avances")) as provider:
            kwargs = {"headers": {"X-API-Key": "c" * 40}}
            audio = audio_source().model_dump(exclude_none=True)
            path = "/vehiculos/1/fausto/interpretar"
            rejected = client.post(path, json={**audio, "mime": "audio/webm", "practica": True}, **kwargs)
            self.assertEqual(rejected.status_code, 422)
            provider.assert_not_called()
            response = client.post(path, json={**audio, "practica": True}, **kwargs)
            self.assertEqual(response.status_code, 200)
            self.assertFalse(response.json()["valido"])
            self.assertEqual(response.json()["transcripcion"], "No avances")
            self.assertEqual(runtime.fausto.plans, {})
