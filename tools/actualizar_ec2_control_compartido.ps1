#Requires -RunAsAdministrator
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-f0-9]{40}$')]
    [string]$Revision,
    [Parameter(Mandatory)]
    [ValidateRange(1, 2147483647)]
    [int]$CompradorId
)

$ErrorActionPreference = 'Stop'
$instalacion = (Resolve-Path -LiteralPath 'C:\Users\Administrator\Desktop\websocket_iot').Path
$nombreTarea = 'VehiculoIoT-API'
$urlSalud = 'http://127.0.0.1:8000/health/rds'
$python = Join-Path $instalacion '.venv\Scripts\python.exe'
$campos = @('app/config.py', 'app/models/api.py', 'app/api/routes.py', 'app/services/commercial_service.py')
$archivos = $campos + @('.env')
$marca = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$temporal = Join-Path $env:TEMP "vehiculo-control-compartido-$marca"
$respaldo = Join-Path $instalacion "respaldo_control_compartido_$marca"

function Wait-IotHealth {
    for ($i = 0; $i -lt 15; $i++) {
        try {
            $health = Invoke-RestMethod -Uri $urlSalud -TimeoutSec 4
            if ($health.status -eq 'ok' -and $health.database -eq 'RDS') { return }
        } catch {
            if ($i -eq 14) { throw }
        }
        Start-Sleep -Seconds 2
    }
    throw 'La API no confirmó la conexión a RDS.'
}

function Wait-IotPort {
    for ($i = 0; $i -lt 15; $i++) {
        if (-not (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue)) { return }
        Start-Sleep -Seconds 1
    }
    throw 'La tarea no liberó el puerto de la API.'
}

$tarea = Get-ScheduledTask -TaskName $nombreTarea
if ($tarea.State -ne 'Running' -or -not ($tarea.Actions | Where-Object {
    $_.WorkingDirectory -eq $instalacion -or $_.Arguments -like "*$instalacion\despliegue\iniciar_api.cmd*"
})) {
    throw "La tarea $nombreTarea no está activa en la instalación esperada."
}
Wait-IotHealth

foreach ($archivo in $campos) {
    $destino = Join-Path $temporal $archivo
    New-Item -ItemType Directory -Path (Split-Path -Parent $destino) -Force | Out-Null
    Invoke-WebRequest -UseBasicParsing -Uri "https://raw.githubusercontent.com/Bauliere/vehiculo_Iot/$Revision/$archivo" -OutFile $destino -TimeoutSec 20
}
& $python -m py_compile ($campos | ForEach-Object { Join-Path $temporal $_ })
if ($LASTEXITCODE -ne 0) { throw 'La revisión no compiló con el Python de EC2.' }

foreach ($archivo in $archivos) {
    $destino = Join-Path $respaldo $archivo
    New-Item -ItemType Directory -Path (Split-Path -Parent $destino) -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $instalacion $archivo) -Destination $destino
}

$rutaEnv = Join-Path $instalacion '.env'
$envActual = [IO.File]::ReadAllText($rutaEnv)
$entrada = "SHARED_CONTROL_BUYER_ID=$CompradorId"
$patron = '(?im)^[ \t]*SHARED_CONTROL_BUYER_ID[ \t]*=[^\r\n]*'
$envNuevo = if ($envActual -match $patron) {
    [regex]::Replace($envActual, $patron, $entrada)
} else {
    $envActual.TrimEnd("`r", "`n") + "`r`n$entrada`r`n"
}

Stop-ScheduledTask -TaskName $nombreTarea
try {
    Wait-IotPort
} catch {
    Start-ScheduledTask -TaskName $nombreTarea
    throw
}
try {
    foreach ($archivo in $campos) {
        Copy-Item -LiteralPath (Join-Path $temporal $archivo) -Destination (Join-Path $instalacion $archivo) -Force
    }
    [IO.File]::WriteAllText($rutaEnv, $envNuevo, [Text.UTF8Encoding]::new($false))
    Push-Location -LiteralPath $instalacion
    try {
        & $python -B -c "from app.main import app; assert app.state.runtime.settings.shared_control_buyer_id == $CompradorId"
        if ($LASTEXITCODE -ne 0) { throw 'La API no cargó la configuración del comprador.' }
    } finally {
        Pop-Location
    }
    Start-ScheduledTask -TaskName $nombreTarea
    Wait-IotHealth
} catch {
    Stop-ScheduledTask -TaskName $nombreTarea -ErrorAction SilentlyContinue
    Wait-IotPort
    foreach ($archivo in $archivos) {
        Copy-Item -LiteralPath (Join-Path $respaldo $archivo) -Destination (Join-Path $instalacion $archivo) -Force
    }
    Start-ScheduledTask -TaskName $nombreTarea
    Wait-IotHealth
    throw
}
Write-Host "Control compartido activo para el comprador $CompradorId. RDS disponible. Respaldo: $respaldo"
