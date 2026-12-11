import asyncio
import json
import logging
import secrets
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime

from fastapi import WebSocketDisconnect

from app.async_db import run_db
from app.errors import ApiError
from app.services.commercial_store import Actor, FleetStore, IdentityStore, utcnow
from app.services.exhibition_store import ExhibitionStore
from app.websocket.websocket_manager import event

logger = logging.getLogger(__name__)
SHARED_CONTROL_PULSE_SECONDS = 0.65


@dataclass
class Channel:
    id: str
    actor: Actor
    vehicle_id: int
    socket: object
    expires: datetime
    last_command: float = float("-inf")
    command_until: float = float("-inf")


class CommercialService:
    def __init__(self, runtime):
        self.runtime = runtime
        self.fleet = FleetStore(runtime.database)
        self.identity = IdentityStore(runtime.database)
        self.exhibition = ExhibitionStore(runtime.database, runtime.settings.exhibition_assigned_unit_ids)
        # El mismo worker serializa permisos, entregas, reservas y publicación de órdenes.
        self.gate = asyncio.Lock()
        self.channels = {}
        self.devices = {}
        self.auxiliary_states = {}
        self.operators = {}
        self.reservations = {}
        self.reservations_loaded = False
        self.pending_stops = set()
        self.limits = {}
        self.task = None
        self.cleanups = set()

    @property
    def active(self):
        return self.runtime.settings.commercial_enabled

    @property
    def display_enabled(self):
        return self.active and self.runtime.settings.exhibition_enabled

    def limit(self, action, key, maximum):
        now = time.monotonic()
        history = self.limits.setdefault(action, deque())
        while history and now - history[0][0] >= 60:
            history.popleft()
        if len(history) >= 160 or sum(value == key for _, value in history) >= maximum:
            raise ApiError(429, "Demasiadas solicitudes. Espera un minuto para intentar de nuevo.")
        history.append((now, key))

    @staticmethod
    def enforce_role(actor, *allowed):
        if actor.role not in allowed:
            raise ApiError(403, "La cuenta no tiene permiso para esta operación.")
        return actor

    async def access_unit(self, actor, vehicle_id):
        unit = await run_db(self.fleet.unit, vehicle_id)
        if (unit["activo"] and unit["estado_comercial"] == "vendida" and (
            (actor.role == "usuario" and unit["id_cliente"] == actor.account_id) or
            (actor.role == "administrador" and unit["soporte_hasta"] is not None)
        )):
            return unit
        raise ApiError(403, "Esta unidad requiere asignación o autorización de soporte vigente.")

    def require_connected(self, vehicle_id):
        if not self.reservations_loaded:
            raise ApiError(503, "Espera a que se recuperen las reservas de exhibición.")
        if vehicle_id in self.pending_stops:
            raise ApiError(409, "Hay una detención pendiente. Espera la recuperación del vehículo.")
        if vehicle_id not in self.devices:
            raise ApiError(409, "El dispositivo de esta unidad está desconectado.")

    def control_channel(self, actor, vehicle_id, channel_id):
        channel = self.channels.get(channel_id)
        if not channel or channel.actor.digest != actor.digest or channel.vehicle_id != vehicle_id or channel.expires <= utcnow():
            raise ApiError(409, "Conecta el canal WSS de esta pestaña antes de enviar órdenes.")
        return channel

    def shares_control(self, actor):
        buyer_id = self.runtime.settings.shared_control_buyer_id
        return buyer_id is not None and actor.role == "usuario" and actor.account_id == buyer_id

    def claim(self, actor, vehicle_id, channel_id):
        self.require_connected(vehicle_id)
        if actor.role != "invitado" and vehicle_id in self.reservations:
            raise ApiError(409, "La unidad tiene una reserva de invitado activa.")
        channel = self.control_channel(actor, vehicle_id, channel_id)
        operator_id = self.operators.get(vehicle_id, channel_id)
        if operator_id != channel_id:
            operator = self.channels.get(operator_id)
            if not (self.shares_control(actor) and operator and self.shares_control(operator.actor)):
                raise ApiError(409, "Otra pestaña tiene el mando de esta unidad.")
            if vehicle_id in self.runtime.demos.runs or time.monotonic() < operator.command_until:
                raise ApiError(409, "Otra sesión está moviendo la unidad. Suelta el mando y vuelve a intentarlo.")
        self.operators[vehicle_id] = channel_id
        return channel

    async def stop(self, vehicle_id):
        control = self.runtime.control
        running = self.runtime.demos.runs.get(vehicle_id)
        if running:
            running.cancel_event.set()
            await asyncio.shield(running.done.wait())
        async with control.lock_for(vehicle_id):
            state = await run_db(control.finalize_demo, vehicle_id)
            await self.runtime.websocket_manager.publicar(vehicle_id, event(
                "movimiento_individual", vehicle_id, state.get("comando"), state.get("codigo"),
                origen="SEGURIDAD", id_comando=state.get("id_comando"), estado=state,
            ))
        self.pending_stops.discard(vehicle_id)
        return state

    async def quiesce(self, vehicle_id):
        self.operators.pop(vehicle_id, None)
        try:
            await self.stop(vehicle_id)
            return True
        except ApiError:
            self.pending_stops.add(vehicle_id)
            logger.warning("Detención pendiente para la unidad %s.", vehicle_id)
            return False

    async def move(self, actor, vehicle_id, channel_id, command_id, origin, *, min_interval=0.05, release=False):
        commands = await run_db(self.runtime.catalog.commands, vehicle_id)
        command = next((row for row in commands if row["id_comando"] == command_id and row["activo"]), None)
        if not command:
            raise ApiError(404, "El comando activo no pertenece a esta unidad.")
        if command["nombre"].strip().upper() == "DETENER":
            if release and self.shares_control(actor):
                self.control_channel(actor, vehicle_id, channel_id)
                if self.operators.get(vehicle_id) != channel_id:
                    raise ApiError(409, "Esta sesión no tiene un movimiento que soltar.")
            if vehicle_id in self.runtime.demos.runs:
                await self.stop(vehicle_id)
            result = await self.runtime.control.move(vehicle_id, command_id, origin)
            operator = self.channels.get(self.operators.get(vehicle_id))
            if operator and self.shares_control(operator.actor):
                operator.command_until = float("-inf")
            was_pending = vehicle_id in self.pending_stops
            self.pending_stops.discard(vehicle_id)
            if was_pending and vehicle_id in self.devices:
                await self.notify_device(vehicle_id, True)
            return result
        channel = self.claim(actor, vehicle_id, channel_id)
        if time.monotonic() - channel.last_command < min_interval:
            raise ApiError(429, "Espera antes de enviar otra orden.")
        channel.last_command = time.monotonic()
        result = await self.runtime.control.move(vehicle_id, command_id, origin)
        channel.command_until = time.monotonic() + SHARED_CONTROL_PULSE_SECONDS
        return result

    def start_demo(self, actor, vehicle_id, channel_id, demo_id):
        self.claim(actor, vehicle_id, channel_id)
        def prepare(vid, did):
            return self.fleet.safe_steps(self.runtime.control.prepare_demo(vid, did))
        return self.runtime.demos.start(vehicle_id, demo_id, prepare=prepare)

    async def finish_reservation(self, vehicle_id, reason):
        if vehicle_id in self.reservations:
            # Impide abrir otro canal mientras se detiene el vehículo y se cierra la reserva en RDS.
            self.reservations[vehicle_id] = min(self.reservations[vehicle_id], utcnow())
        self.retire(lambda channel: channel.vehicle_id == vehicle_id and channel.actor.role == "invitado", reason)
        stopped = await self.quiesce(vehicle_id)
        if stopped:
            await run_db(self.exhibition.end, vehicle_id, reason, True)
            self.reservations.pop(vehicle_id, None)
            await self.notify_reservation(vehicle_id)
        return stopped

    async def reclaim(self, actor, vehicle_id, channel_id):
        self.enforce_role(actor, "usuario")
        await self.access_unit(actor, vehicle_id)
        self.control_channel(actor, vehicle_id, channel_id)
        if vehicle_id in self.reservations:
            if not await self.finish_reservation(vehicle_id, "recuperar_por_comprador"):
                raise ApiError(503, "La detención sigue pendiente. Espera antes de recuperar el mando.")
        self.claim(actor, vehicle_id, channel_id)

    async def notify_reservation(self, vehicle_id):
        message = event("reserva_invitado", vehicle_id, activa=vehicle_id in self.reservations)
        for channel in tuple(self.channels.values()):
            if channel.vehicle_id == vehicle_id and channel.actor.role != "invitado":
                await self.manager.enviar(vehicle_id, channel.socket, message)

    async def reserve(self, vehicle_id):
        if not self.display_enabled:
            raise ApiError(403, "Las pruebas de exhibición están pausadas por la empresa.")
        unit = await run_db(self.fleet.unit, vehicle_id)
        if unit["estado_comercial"] != "exhibicion" and not (
            unit["estado_comercial"] == "vendida" and str(vehicle_id) in self.exhibition.assigned_unit_ids.split(",")
        ):
            raise ApiError(404, "La unidad de exhibición no existe.")
        self.require_connected(vehicle_id)
        if vehicle_id in self.occupied_units():
            raise ApiError(409, "La unidad está en uso. Intenta de nuevo cuando se libere el control.")
        data = await run_db(self.exhibition.reserve, vehicle_id)
        self.reservations[vehicle_id] = data["vence"].replace(tzinfo=None)
        await self.notify_reservation(vehicle_id)
        return data

    def occupied_units(self):
        return set(self.reservations) | set(self.operators) | set(self.runtime.demos.runs)

    def filter_availability(self, models):
        occupied = self.occupied_units()
        for model in models:
            for unit in model["unidades"]:
                vehicle_id = unit["id_vehiculo"]
                unit["ocupada"] = bool(unit["ocupada"] or vehicle_id in occupied)
                unit["disponible"] = (self.display_enabled and self.reservations_loaded and not unit["ocupada"] and vehicle_id in self.devices
                                       and vehicle_id not in self.pending_stops)
        return models

    @property
    def manager(self):
        return self.runtime.websocket_manager

    def retire(self, predicate, reason=""):
        for key, channel in tuple(self.channels.items()):
            if predicate(channel):
                self.channels.pop(key)
                self.manager.cerrar(channel.vehicle_id, channel.socket, 1008, reason=reason)

    async def revoke(self, predicate):
        affected = {channel.vehicle_id for key, channel in self.channels.items()
                    if predicate(channel) and self.operators.get(channel.vehicle_id) == key}
        self.retire(predicate)
        for vehicle_id in affected:
            await self.quiesce(vehicle_id)

    async def prepare_unit_change(self, vehicle_id):
        if vehicle_id in self.reservations:
            if not await self.finish_reservation(vehicle_id, "cambio_inventario"):
                raise ApiError(409, "Espera a que se confirme la detención antes de editar la unidad.")
        if vehicle_id in self.operators or vehicle_id in self.runtime.demos.runs or vehicle_id in self.pending_stops:
            if not await self.quiesce(vehicle_id):
                raise ApiError(409, "No se confirmó la detención previa al cambio de inventario.")
        self.retire(lambda channel: channel.vehicle_id == vehicle_id)

    async def browser_socket(self, websocket, vehicle_id):
        protocols = websocket.scope.get("subprotocols", [])
        token = next((protocol[5:] for protocol in protocols if protocol.startswith("auth.")), "")
        from app.security import TRUSTED_ORIGINS
        origin = websocket.headers.get("origin")
        host = websocket.url.netloc
        own_origin = f"https://{host}"
        if websocket.url.hostname in {"127.0.0.1", "localhost"}:
            own_origin = f"http://{host}"
        if "iot.v1" not in protocols or origin not in (*TRUSTED_ORIGINS, own_origin):
            raise ApiError(403, "El canal del navegador requiere un origen autorizado.")
        async with self.gate:
            is_guest = token.startswith("g_")
            if is_guest:
                if not self.display_enabled:
                    raise ApiError(403, "La exhibición está pausada.")
                actor = await run_db(self.exhibition.guest, token)
                if actor.vehicle_id != vehicle_id or self.reservations.get(vehicle_id) != actor.expires:
                    raise ApiError(403, "La reserva no corresponde a esta unidad.")
                if any(channel.actor.digest == actor.digest for channel in self.channels.values()):
                    raise ApiError(409, "La prueba ya tiene una pestaña conectada.")
                state = None
                expires = actor.expires
            else:
                actor = await run_db(self.identity.account, token)
                unit = await self.access_unit(actor, vehicle_id)
                expires = (min(actor.expires, unit["soporte_hasta"].replace(tzinfo=None))
                           if actor.role == "administrador" else actor.expires)
                state = await run_db(self.runtime.catalog.state, vehicle_id)
            channel_id = secrets.token_urlsafe(18)
            await self.manager.conectar(vehicle_id, websocket, subprotocol="iot.v1")
            channel = Channel(channel_id, actor, vehicle_id, websocket, expires)
            self.channels[channel_id] = channel
            if not is_guest:
                await self.manager.enviar(vehicle_id, websocket, self.initial_event(vehicle_id, state))
            await self.manager.enviar(vehicle_id, websocket, event(
                "canal_control", vehicle_id, canal=channel_id,
                control_compartido=self.shares_control(actor),
                dispositivo=vehicle_id in self.devices and vehicle_id not in self.pending_stops,
                reserva_invitado=vehicle_id in self.reservations))
            if auxiliary_state := self.auxiliary_states.get(vehicle_id):
                await self.manager.enviar(vehicle_id, websocket, auxiliary_state)
        try:
            while True:
                await websocket.receive_text()
        finally:
            await self.keep_cleanup(self.browser_disconnected(channel))

    async def browser_disconnected(self, channel):
        async with self.gate:
            if self.channels.pop(channel.id, None):
                vehicle_id = channel.vehicle_id
                self.manager.desconectar(vehicle_id, channel.socket)
                if channel.actor.role == "invitado":
                    await self.finish_reservation(vehicle_id, "desconexion_exhibicion")
                elif self.operators.get(vehicle_id) == channel.id:
                    await self.quiesce(vehicle_id)

    @staticmethod
    def initial_event(vehicle_id, state):
        return event("estado_inicial", vehicle_id,
                     state.get("comando") if state else None, state.get("codigo") if state else None, estado=state)

    async def device_socket(self, websocket, vehicle_id, credential):
        async with self.gate:
            if not await run_db(self.identity.device, vehicle_id, credential):
                raise ApiError(401, "Credencial de dispositivo inválida.")
            if vehicle_id in self.devices:
                raise ApiError(409, "La unidad ya tiene un dispositivo conectado.")
            state = await run_db(self.runtime.catalog.state, vehicle_id)
            await self.manager.conectar(vehicle_id, websocket)
            self.devices[vehicle_id] = websocket
            await self.manager.enviar(vehicle_id, websocket, self.initial_event(vehicle_id, state))
            if vehicle_id not in self.pending_stops or await self.quiesce(vehicle_id):
                await self.notify_device(vehicle_id, True)
        try:
            while True:
                await self.handle_auxiliary_state(vehicle_id, websocket, await websocket.receive_text())
        finally:
            await self.keep_cleanup(self.device_disconnected(vehicle_id, websocket))

    async def handle_auxiliary_state(self, vehicle_id, websocket, text):
        if len(text) > 128 or self.devices.get(vehicle_id) is not websocket:
            return
        try:
            data = json.loads(text)
        except (ValueError, RecursionError):
            return
        if (not isinstance(data, dict) or data.keys() != {"tipo", "luces", "sonido"}
                or data["tipo"] != "auxiliares" or type(data["luces"]) is not bool or type(data["sonido"]) is not bool):
            return
        state = event("auxiliares", vehicle_id, luces=data["luces"], sonido=data["sonido"])
        self.auxiliary_states[vehicle_id] = state
        for channel in tuple(self.channels.values()):
            if channel.vehicle_id == vehicle_id:
                await self.manager.enviar(vehicle_id, channel.socket, state)

    async def device_disconnected(self, vehicle_id, websocket):
        async with self.gate:
            self.manager.desconectar(vehicle_id, websocket)
            self.devices.pop(vehicle_id, None)
            self.auxiliary_states.pop(vehicle_id, None)
            # Un POST enviado antes de la caída puede llegar después de la reconexión.
            # Renueva los canales sin cerrar la pestaña ni cancelar la reserva.
            for channel in tuple(self.channels.values()):
                if channel.vehicle_id == vehicle_id:
                    self.channels.pop(channel.id)
                    channel.id = secrets.token_urlsafe(18)
                    self.channels[channel.id] = channel
            await self.notify_device(vehicle_id, False)
            if vehicle_id in self.reservations or vehicle_id in self.operators or vehicle_id in self.runtime.demos.runs:
                await self.quiesce(vehicle_id)

    async def keep_cleanup(self, coroutine):
        # El cierre del transporte puede cancelar la tarea ASGI. La parada debe continuar.
        task = asyncio.create_task(coroutine)
        self.cleanups.add(task)
        task.add_done_callback(self.cleanup_done)
        await asyncio.shield(task)

    def cleanup_done(self, task):
        self.cleanups.discard(task)
        if not task.cancelled() and task.exception():
            logger.warning("Cierre de canal pendiente (%s).", type(task.exception()).__name__)

    async def notify_device(self, vehicle_id, connected):
        for channel in tuple(self.channels.values()):
            if channel.vehicle_id == vehicle_id:
                await self.manager.enviar(vehicle_id, channel.socket, event(
                    "dispositivo", vehicle_id, conectado=connected, canal=channel.id,
                ))

    async def socket(self, websocket, vehicle_id):
        try:
            credential = websocket.headers.get("x-device-key")
            if credential:
                await self.device_socket(websocket, vehicle_id, credential)
            else:
                await self.browser_socket(websocket, vehicle_id)
        except WebSocketDisconnect:
            pass
        except ApiError as error:
            logger.debug("Canal WSS de la unidad %s rechazado (HTTP %s). %s", vehicle_id, error.status_code, error.detail)
            await self.manager.close_socket(websocket, 1008 if error.status_code < 500 else 1011)

    async def supervise(self):
        while True:
            try:
                async with self.gate:
                    if not self.reservations_loaded:
                        for row in await run_db(self.exhibition.open_reservations):
                            self.reservations.setdefault(row["id_vehiculo"], utcnow())
                        self.reservations_loaded = True
                    now = utcnow()
                    await self.revoke(lambda channel: channel.actor.role != "invitado" and channel.expires <= now)
                    for vehicle_id, expires in tuple(self.reservations.items()):
                        if expires <= now:
                            await self.finish_reservation(vehicle_id, "fin_exhibicion")
                    for vehicle_id in self.pending_stops.copy():
                        if self.reservations.get(vehicle_id, datetime.max) > now:
                            if await self.quiesce(vehicle_id) and vehicle_id in self.devices:
                                await self.notify_device(vehicle_id, True)
            except ApiError as error:
                logger.warning("Supervisión comercial aplazada (HTTP %s).", error.status_code)
            await asyncio.sleep(1)

    def start(self):
        if self.active:
            self.task = asyncio.create_task(self.supervise())

    async def shutdown(self):
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
            await asyncio.gather(*tuple(self.cleanups), return_exceptions=True)
            for vehicle_id in tuple(self.reservations):
                try:
                    await self.finish_reservation(vehicle_id, "reinicio_servidor")
                except ApiError:
                    logger.warning("Reserva pendiente al cerrar el servidor para la unidad %s.", vehicle_id)
