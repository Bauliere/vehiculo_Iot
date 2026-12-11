"""Tres sesiones del comprador con la API y WSS reales y una ESP simulada."""

from contextlib import ExitStack
from datetime import timedelta
from unittest import TestCase

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.services.commercial_store import Actor, utcnow
from app.websocket.websocket_manager import event


class SharedControlTests(TestCase):
    def test_three_buyers_can_take_turns_on_the_same_vehicle(self):
        app = create_app(Settings(_env_file=None, commercial_enabled=True, shared_control_buyer_id=2))
        runtime = app.state.runtime
        service = runtime.commercial
        expires = utcnow() + timedelta(hours=1)
        accounts = {name: Actor("usuario", name.encode(), expires, account_id=buyer)
                    for name, buyer in [("phone", 2), ("laptop", 2), ("teacher", 2), ("other", 3)]}
        service.identity.account = accounts.__getitem__
        service.identity.device = lambda unit, key: key == "test-device"
        service.exhibition.open_reservations = lambda: []
        service.fleet.unit = lambda unit: {"activo": True, "estado_comercial": "vendida", "id_cliente": 2 if unit == 1 else 3}
        commands = {1: "AVANZAR", 2: "RETROCEDER", 3: "GIRAR_IZQUIERDA", 9: "DETENER"}

        def state(unit, command=9):
            return {"id_vehiculo": unit, "vehiculo": "Vehículo de prueba", "id_comando": command,
                    "comando": commands[command], "codigo": command, "conectado": True}

        runtime.catalog.state = state
        runtime.catalog.commands = lambda unit: [
            {"id_comando": key, "nombre": name, "activo": True}
            for key, name in commands.items()
        ]
        runtime.control.finalize_demo = state

        async def move(unit, command, origin):
            row = state(unit, command)
            await runtime.websocket_manager.publicar(unit, event(
                "movimiento_individual", unit, commands[command], command,
                id_comando=command, origen=origin, estado=row,
            ))
            return {"mensaje": "Movimiento de prueba", "id_vehiculo": unit,
                    "id_comando": command, "origen": origin, "estado": row}

        runtime.control.move = move

        with TestClient(app) as client, ExitStack() as stack:
            def open_device(unit):
                socket = stack.enter_context(client.websocket_connect(
                    f"/ws/vehiculos/{unit}", headers={"X-Device-Key": "test-device"}))
                self.assertEqual(socket.receive_json()["tipo"], "estado_inicial")
                return socket

            def open_browser(unit, name):
                socket = stack.enter_context(client.websocket_connect(
                    f"/ws/vehiculos/{unit}", headers={"Origin": "http://127.0.0.1:5500"},
                    subprotocols=["iot.v1", "auth." + name]))
                self.assertEqual(socket.receive_json()["tipo"], "estado_inicial")
                channel = socket.receive_json()
                self.assertTrue(channel["dispositivo"])
                return socket, {"Authorization": "Bearer " + name, "X-IoT-Channel": channel["canal"]}

            def send(unit, headers, command, status=200, *, release=False):
                response = client.post(f"/vehiculos/{unit}/movimientos", headers=headers,
                                       json={"id_comando": command, "origen": "API", "liberar_mando": release})
                self.assertEqual(response.status_code, status, response.text)

            def observe(sockets, command):
                for socket in sockets:
                    self.assertEqual(socket.receive_json()["id_comando"], command)

            async def expire_pulse(unit):
                service.channels[service.operators[unit]].command_until = float("-inf")

            async def make_reservation():
                service.reservations[1] = expires

            async def clear_reservation():
                service.reservations.clear()

            device = open_device(1)
            phone, phone_headers = open_browser(1, "phone")
            laptop, laptop_headers = open_browser(1, "laptop")
            teacher, teacher_headers = open_browser(1, "teacher")
            observers = (phone, laptop, teacher, device)
            send(1, {**teacher_headers, "X-IoT-Channel": phone_headers["X-IoT-Channel"]}, 1, 409)
            send(1, phone_headers, 1)
            observe(observers, 1)
            send(1, laptop_headers, 2, 409)
            send(1, laptop_headers, 9, 409, release=True)
            send(1, phone_headers, 9, release=True)
            observe(observers, 9)
            send(1, laptop_headers, 2)
            observe(observers, 2)
            client.portal.call(expire_pulse, 1)
            send(1, teacher_headers, 3)
            observe(observers, 3)
            send(1, laptop_headers, 9, 409, release=True)
            send(1, laptop_headers, 9)
            observe(observers, 9)
            client.portal.call(make_reservation)
            send(1, phone_headers, 1, 409)
            client.portal.call(clear_reservation)

            second_device = open_device(2)
            first, first_headers = open_browser(2, "other")
            second, second_headers = open_browser(2, "other")
            send(2, first_headers, 1)
            observe((second_device, first, second), 1)
            client.portal.call(expire_pulse, 2)
            send(2, second_headers, 2, 409)
