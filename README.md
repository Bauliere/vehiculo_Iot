# Máquina de carga IoT

Plataforma web de control, monitoreo y administración de unidades IoT. Control incluye joystick, caja, luces, sonido, DETENER y recorridos. Monitoreo muestra el gemelo digital, el último estado y hasta diez movimientos individuales de RDS. Administración gestiona modelos, unidades, clientes, asignaciones, demostraciones y auditoría.

[GitHub Pages](https://bauliere.github.io/vehiculo_Iot/) · [Swagger UI](https://vehiculo-iot.34-225-114-88.sslip.io/docs) · [Guía de instalación y pruebas](docs/guia/MONITOREO_4_2.md)

[Actividad 4.3 · Contratos, diagrama y pruebas](docs/guia/ACTIVIDAD_4_3.md) · [Despliegue en EC2 y GitHub](docs/guia/DESPLEGAR_4_3.md)

[Práctica 5.4 · Gemelo digital, OpenSCAD y pruebas](docs/guia/5_4/README.md)

En Control, abre **Gestos** o **Giroscopio** debajo de Recorridos guiados. Puedes probar ambos en el gemelo y, con una sesión autorizada, dirigir la unidad. El gemelo flotante aparece cuando se concede acceso a una unidad y se integra en Monitoreo al abrir esa pestaña.

## Abrir en local

Desde la raíz del repositorio, con Python instalado:

```powershell
cd docs
py assets/servidor_local.py
```

Abre [http://127.0.0.1:5500/](http://127.0.0.1:5500/). Mantén la terminal abierta y pulsa Ctrl+C para detener el servidor. La interfaz usa la API de AWS configurada en `docs/assets/js/config.js`. En GitHub Pages basta con un navegador y conexión a internet.

Para una API local en el puerto 8000 usa [127.0.0.1:5500/?api=local](http://127.0.0.1:5500/?api=local). Configura el backend para la copia MySQL de ensayo y arráncalo con `python -m app.main`. Las variables de despliegue se documentan en `.env.example`. `COMMERCIAL_ENABLED` activa 4.3 y `EXHIBITION_ENABLED` habilita reservas en unidades preparadas.

| Rol | Acceso |
| --- | --- |
| Administrador | Inventario, clientes, asignaciones, demostraciones de empresa y auditoría. Control y monitoreo cuando un comprador autoriza soporte. |
| Usuario | Unidades asignadas, Control, Monitoreo, demos privadas y autorización temporal de soporte. |
| Invitado | Catálogo público y reserva exclusiva de una unidad habilitada hasta por 15 minutos. |

La configuración `EXHIBITION_ASSIGNED_UNIT_IDS` permite ofrecer unidades concretas en el catálogo mientras conservan su asignación. Durante la reserva, el comprador puede consultar la unidad y el invitado tiene el mando de movimiento. [Configuración en EC2](docs/guia/DESPLEGAR_4_3.md#actualizar-ec2-para-exhibir-mc-001-con-comprador-asignado).

## Manejo y monitoreo

- Arrastra el joystick o usa las flechas del teclado con el joystick enfocado. La palanca de la caja responde al arrastre, toque y flechas verticales. Al soltar se solicita DETENER.
- Luces y sonido alternan con cada pulsación. Sus LEDs reflejan la alternancia observada durante la sesión. La comprobación del estado físico se hace en el carrito.
- La DEMO 1 se carga si está activa. Elige el recorrido y mantén pulsado **Iniciar DEMO** hasta que se llene el botón. Los eventos de cada paso iluminan o mueven el control correspondiente. DETENER tiene prioridad sobre la secuencia.
- Monitoreo consulta estado e historial por REST, recibe eventos por el mismo WSS y recupera datos cuando vuelve la conexión. El historial muestra hasta diez filas persistidas, en hora de Ciudad de México. Los pasos internos de DEMO actualizan el estado y quedan fuera del historial individual.
- CONTROL y MONITOREO caben en la pantalla del teléfono y la laptop. En horizontal, la barra de acciones queda al costado en el teléfono. El historial se consulta por páginas cuando hace falta. Pulsa el icono junto a CONTROL / IoT para cambiar la paleta, incluida Rojo grafito.
- Pantalla completa enfoca Control. Fausto.IA está en la barra de mandos, junto a Luces, Sonido y Recorridos. Interpreta texto o voz y ejecuta el recorrido autorizado. Los cambios persistentes se gestionan en Administración. [Configuración de Fausto.IA](docs/README.md#faustoia-y-pantalla-completa).

## Estructura

### Práctica 5.3 en Fausto.IA

Inicia sesión con el comprador, abre **Fausto.IA** y activa **Modo práctica 5.3**.
Graba hasta ocho segundos o escribe una instrucción. El audio se envía al proveedor
elegido. La transcripción, el código del catálogo y la latencia aparecen antes de
confirmar. Pulsa **Habilitar simulación** y **Confirmar** para simular un solo pulso
de 500 a 1000 ms. **Cancelar** descarta la propuesta. **Detener** funciona directamente
en el simulador y desarma. Si cambias de proveedor, ocultas la página o falla la
interpretación, habilita de nuevo la simulación.

Usa «A ver, este… hazte un poquito a la derecha» o «Haz lo contrario de ir hacia
delante» para probar frases naturales. «No avances» y «Avanza y luego gira»
deben quedar sin propuesta válida. El modo práctica usa el mismo endpoint REST
autenticado de Fausto para interpretar y validar el catálogo. La confirmación
solo cambia el estado del simulador y el registro del chat.
Si el proveedor está indisponible, elige **Texto local** para practicar con un
conjunto de frases de ejemplo y consultar el código mediante REST.

En EC2 se configura el proveedor en `.env`, según `.env.example`. El modo
habitual usa `FAUSTO_PROVIDER`; el modo práctica ofrece Gemini, Groq u OpenAI.
Gemini acepta el WAV directamente. Groq usa Whisper y el chat configurado.
OpenAI usa GPT-Transcribe y GPT-6 Luna. ChatGPT Pro y la facturación de la API
se administran por separado. El servidor valida formato, duración y salida del
modelo y limita peticiones. Las claves permanecen en EC2. Un 429 se informa
para que el usuario pueda elegir otro proveedor manualmente.

**Actualizar EC2.** Descarga el ZIP de la rama publicada y extrae el código a
`%TEMP%` desde PowerShell de tu servidor. Ejecuta `tools\actualizar_ec2_5_3.ps1`
del ZIP como administrador. El script actualiza cuatro archivos Python, respalda
los originales, reinicia `VehiculoIoT-API` y comprueba que la API responda con
la nueva opción y que RDS siga disponible. Conserva el `.env` instalado.

```powershell
$fausto53 = Join-Path $env:TEMP ('fausto53-' + (Get-Date -Format yyyyMMdd-HHmmss))
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/Bauliere/vehiculo_Iot/archive/refs/heads/main.zip' -OutFile "$fausto53.zip" -ErrorAction Stop
Expand-Archive -LiteralPath "$fausto53.zip" -DestinationPath $fausto53 -ErrorAction Stop
Unblock-File -LiteralPath "$fausto53\vehiculo_Iot-main\tools\actualizar_ec2_5_3.ps1"
& "$fausto53\vehiculo_Iot-main\tools\actualizar_ec2_5_3.ps1"
```

### Archivos principales

| Ruta | Contenido |
|---|---|
| `docs/index.html` | Navegación y vistas integradas, incluido el catálogo de exhibición |
| `docs/assets/css`, `docs/assets/images`, `docs/assets/vendor` | Estilos, imágenes, favicon y Bootstrap |
| `docs/assets/js/components` | Vistas, navegación, joystick, palanca y animaciones |
| `docs/assets/js/controllers`, `domain`, `state` | Órdenes, catálogo y sincronización |
| `docs/assets/js/services` | REST, sesión temporal, WSS y diagnóstico |
| `docs/assets/react-bits` | Componentes visuales y configuración para compilarlos |
| `app/api`, `app/services` | Rutas FastAPI y reglas de negocio |
| `app/database.py`, `app/websocket` | Conexión TLS con RDS y distribución de eventos |
| `firmware/MAQUINA_CARGA_WSS` | Sketch NodeMCU con autenticación WSS por unidad |
| `docs/tests`, `tests` | Pruebas de la interfaz y autorización |

FastAPI corre en EC2, detrás de Caddy. La base `vehiculo_iot` conserva los 21 procedimientos almacenados. El navegador consulta `GET /vehiculos/1/estado`, `GET /vehiculos/1/historial` y escucha `/ws/vehiculos/1`. `/health` comprueba la API y `/health/rds` comprueba la lectura de RDS.

## Acceso automático de 4.1 y 4.2

Con el modo comercial desactivado, `GET /control/sesion` entrega una sesión de 15 minutos para movimientos y DEMO del vehículo configurado. El navegador la guarda en memoria. Las claves maestras se configuran en el `.env` de la instancia.

El modo está desactivado por defecto. Al activar `PUBLIC_CONTROL_ENABLED=true` con `PUBLIC_CONTROL_VEHICLE_ID=1`, cualquier visitante puede operar el vehículo 1. Las operaciones administrativas requieren su clave. Para cerrar el acceso público, cambia la variable a `false` y reinicia `VehiculoIoT-API`.

La guía explica dónde extraer el ZIP, cómo reiniciar la tarea y cómo comprobar la sesión en AWS. GitHub Pages publica `main` desde `/docs`. Publica la interfaz después de comprobar `/control/sesion` en la instancia. [Pasos para AWS y Git](docs/guia/MONITOREO_4_2.md)

## Pruebas

Desde `docs`, con Node.js:

```powershell
node --test tests/*.test.js
```

Desde la raíz, con el entorno virtual de la API preparado:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests
```

La guía 4.3 identifica qué pruebas usan respuestas interceptadas y cuáles usan una copia MySQL con un cliente WSS de dispositivo. [Matriz y ejecución local](docs/guia/ACTIVIDAD_4_3.md#evidencias-y-pendientes-de-actividad).

## Efectos visuales

CRT Warp es el fondo inicial. El botón con el icono de fotografía alterna con Rectángulos y recuerda la elección. Ambos fondos usan la paleta activa. Los archivos compilados están incluidos en `docs/assets/vendor`, así que la página se sigue sirviendo como sitio estático. [CRT Warp de React Bits](https://reactbits.dev/c/backgrounds/crt-warp).

Si editas los componentes en `docs/assets/react-bits`, recompílalos desde `docs` con Node.js y pnpm:

```powershell
pnpm install --frozen-lockfile --ignore-scripts
node assets/react-bits/build.mjs
```

Los componentes proceden del catálogo de React Bits. Los créditos y las licencias están en [iot-effects.LICENSE.txt](docs/assets/vendor/iot-effects.LICENSE.txt).

**Amador Ramírez Jesús Gabriel · 2026**  
Soluciones IoT · Profesor: Víctor Manuel Pinedo Fernández
