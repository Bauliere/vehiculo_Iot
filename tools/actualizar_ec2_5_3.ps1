#Requires -RunAsAdministrator
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$instalacion = 'C:\Users\Administrator\Desktop\websocket_iot'
$fuente = Split-Path -Parent $PSScriptRoot
$nombreTarea = 'VehiculoIoT-API'
$api = 'http://127.0.0.1:8000'
$rutaInterpretacion = '/vehiculos/{id_vehiculo}/fausto/interpretar'
$archivos = @('app\config.py', 'app\api\fausto.py', 'app\services\fausto_service.py', 'app\services\fausto_providers.py')

function Wait-IotApi([bool]$VerificarPractica) {
    for ($i = 0; $i -lt 12; $i++) {
        try {
            $health = Invoke-RestMethod -Uri "$api/health/rds" -TimeoutSec 5
            if ($health.status -ne 'ok' -or $health.database -ne 'RDS') { throw 'Sin diagnóstico de RDS.' }
            if ($VerificarPractica) {
                $apiSchema = Invoke-RestMethod -Uri "$api/openapi.json" -TimeoutSec 5
                $metodo = $apiSchema.paths.PSObject.Properties[$rutaInterpretacion].Value.post
                $props = $metodo.requestBody.content.'application/json'.schema.properties
                if (-not $props.PSObject.Properties['practica']) { throw 'La API todavía sirve la versión anterior.' }
            }
            return
        } catch {
            if ($i -eq 11) { throw }
            Start-Sleep -Seconds 2
        }
    }
}

$tarea = Get-ScheduledTask -TaskName $nombreTarea
if ($tarea.State -ne 'Running' -or -not ($tarea.Actions | Where-Object {
    $_.WorkingDirectory -eq $instalacion -or $_.Arguments -like "*$instalacion\despliegue\iniciar_api.cmd*"
})) { throw "Verifica que $nombreTarea este activa y ejecute $instalacion." }
Wait-IotApi $false

$python = Join-Path $instalacion '.venv\Scripts\python.exe'
Push-Location -LiteralPath $fuente
try {
    & $python -B -c "from app.main import app; assert '$rutaInterpretacion' in app.openapi()['paths']"
    if ($LASTEXITCODE -ne 0) { throw 'La API del paquete no se pudo importar.' }
} finally {
    Pop-Location
}

$respaldo = Join-Path $instalacion ("respaldo_app_fausto53_" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$previos = New-Object 'System.Collections.Generic.HashSet[string]'
foreach ($archivo in $archivos) {
    $null = Get-Item -LiteralPath (Join-Path $fuente $archivo)
    $original = Join-Path $instalacion $archivo
    if (Test-Path -LiteralPath $original) {
        $copia = Join-Path $respaldo $archivo
        New-Item -ItemType Directory -Path (Split-Path -Parent $copia) -Force | Out-Null
        Copy-Item -LiteralPath $original -Destination $copia
        $null = $previos.Add($archivo)
    }
}

Stop-ScheduledTask -TaskName $nombreTarea
try {
    for ($i = 0; Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue; $i++) {
        if ($i -ge 12) { throw 'El puerto de la API no se liberó.' }
        Start-Sleep -Seconds 1
    }
    foreach ($archivo in $archivos) {
        Copy-Item -LiteralPath (Join-Path $fuente $archivo) -Destination (Join-Path $instalacion $archivo) -Force
    }
    Start-ScheduledTask -TaskName $nombreTarea
    Wait-IotApi $true
    Write-Host "Fausto 5.3 activo. RDS ok. Respaldo: $respaldo"
} catch {
    Stop-ScheduledTask -TaskName $nombreTarea -ErrorAction SilentlyContinue
    foreach ($archivo in $archivos) {
        $instalado = Join-Path $instalacion $archivo
        if ($previos.Contains($archivo)) {
            Copy-Item -LiteralPath (Join-Path $respaldo $archivo) -Destination $instalado -Force
        } elseif (Test-Path -LiteralPath $instalado) {
            Remove-Item -LiteralPath $instalado
        }
    }
    Start-ScheduledTask -TaskName $nombreTarea
    Wait-IotApi $false
    throw
}
