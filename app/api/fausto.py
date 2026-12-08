from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request
from pydantic import ValidationError

from app.errors import ApiError
from app.async_db import run_db
from app.security import require_admin, require_control
from app.services.fausto_service import FaustoInput, MAX_BODY_BYTES

VehicleId = Annotated[int, Path(ge=1, le=2_147_483_647)]
PlanId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{22}$")]
router = APIRouter(prefix="/vehiculos/{id_vehiculo}/fausto", tags=["Fausto.IA"])
control_access = [Depends(require_control)]


@router.post(
    "/interpretar",
    summary="Interpretar una instrucción de texto o voz",
    dependencies=control_access,
    openapi_extra={"requestBody": {"required": True, "content": {"application/json": {
        "schema": {"type": "object", "properties": {
            "texto": {"type": "string"},
            "audio": {"type": "string", "description": "Grabación en Base64."},
            "mime": {"type": "string"},
            "practica": {"type": "boolean", "description": "Devuelve una propuesta sin crear un plan ejecutable."},
            "proveedor": {"enum": ["gemini", "groq", "openai"]},
        }},
        "example": {"texto": "Avanza 10 segundos y luego gira a la derecha"},
    }}}},
)
async def interpret(request: Request, id_vehiculo: VehicleId):
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BODY_BYTES:
            raise ApiError(413, "La grabación excede el tamaño permitido.")
        data.extend(chunk)
    try:
        source = FaustoInput.model_validate_json(data)
    except ValidationError:
        raise ApiError(422, "Envía una instrucción de hasta 500 caracteres o una grabación válida.") from None
    client = request.client.host if request.client else ""
    actor = getattr(request.state, "commercial_actor", None)
    runtime = request.app.state.runtime
    quota_key = f"cuenta:{actor.account_id}" if actor and actor.account_id else client
    result = await runtime.fausto.interpret(id_vehiculo, source, quota_key, scope=actor.digest if actor else None)
    if source.practica:
        result["codigo"] = None
        if result["valido"]:
            commands = await run_db(runtime.catalog.commands, id_vehiculo)
            command = next((row for row in commands if row["activo"] and row["nombre"] == result["comando"]), None)
            if command is None:
                raise ApiError(422, "El comando interpretado no está activo en el catálogo de la unidad.")
            result["codigo"] = str(command["codigo"])
    return result


@router.post("/{plan_id}/ejecutar", status_code=202, summary="Ejecutar un plan de movimiento",
             dependencies=control_access)
async def execute(request: Request, id_vehiculo: VehicleId, plan_id: PlanId):
    runtime = request.app.state.runtime
    actor = getattr(request.state, "commercial_actor", None)
    if actor:
        runtime.fausto.get_plan(id_vehiculo, plan_id, actor.digest)
        runtime.commercial.claim(actor, id_vehiculo, request.headers.get("x-iot-channel"))
        return await runtime.fausto.execute(id_vehiculo, plan_id, scope=actor.digest, validate=runtime.commercial.fleet.safe_steps)
    return await runtime.fausto.execute(id_vehiculo, plan_id)


@router.post("/{plan_id}/cancelar", summary="Cancelar una propuesta o detener el recorrido",
             dependencies=control_access)
async def cancel(request: Request, id_vehiculo: VehicleId, plan_id: PlanId):
    actor = getattr(request.state, "commercial_actor", None)
    return await request.app.state.runtime.fausto.cancel(id_vehiculo, plan_id, scope=actor.digest if actor else None)


@router.post("/{plan_id}/confirmar", summary="Confirmar la creación o eliminación de un registro",
             dependencies=[Depends(require_admin)])
async def confirm(request: Request, id_vehiculo: VehicleId, plan_id: PlanId):
    return await request.app.state.runtime.fausto.confirm(id_vehiculo, plan_id)
