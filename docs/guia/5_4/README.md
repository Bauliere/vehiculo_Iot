# Práctica 5.4 · Gemelo digital de Máquina de carga

El gemelo está en **Monitoreo** de CONTROL. El modelo se muestra al acceder a una unidad autorizada. El seguimiento en vivo reutiliza el cliente WSS autenticado de la unidad seleccionada y el catálogo que ya consulta CONTROL.

## Uso

1. Abre CONTROL, entra con acceso a la unidad y abre **Monitoreo**. [CONTROL en GitHub Pages](https://bauliere.github.io/vehiculo_Iot/)
2. Arrastra el modelo para orbitar. Usa los botones de zoom, **Ver cabina**, **Restablecer cámara** y **Pantalla completa** según tu navegador. Ver cabina oculta la caja en la vista de detalle para que se vea a Mei Mei. Restablecer cámara encuadra la pose actual con todas las piezas.
3. Para observar órdenes reales, inicia sesión con una cuenta autorizada, selecciona la unidad 01 y comprueba que indique **En vivo**. Si el seguimiento se interrumpió, pulsa **Seguir WSS**. Haz una prueba desde Control, Fausto.IA, la práctica de visión o la de sensores en su modo AWS. Las tres páginas pueden compartir el flujo WSS. CONTROL, visión y sensores envían el mismo origen API. Un recorrido de Fausto se identifica por su campo fausto_id.
4. **Detener** cancela inmediatamente la animación. También pide la parada por el flujo existente de CONTROL. La respuesta HTTP solo confirma aceptación. Ante desconexión o confirmación WSS ausente el visor queda en espera.

## Gemelo flotante y entradas integradas

Tras iniciar sesión con acceso a la unidad o reservar como invitado, arrastra la barra **Gemelo** y cambia el tamaño desde la esquina o con los botones – y +. El widget conserva el tamaño y la posición mientras navegas. Al seleccionar Monitoreo vuelve a su espacio en el tablero con el mismo modelo y pose.

En Control, **Gestos** y **Giroscopio** aparecen debajo de Recorridos guiados y abren paneles independientes.

- **Gestos.** Activa la cámara y muestra un puño o al menos nueve dedos para habilitar el mando automáticamente. Suma los dedos extendidos de una o dos manos y mantén el gesto 1 s. La barra muestra el avance. Cero dedos detiene al instante. Si pulsas **Detener**, apaga y vuelve a activar la cámara para reanudar. Usa **Efectos visuales** para apagar Sandevistan y Mei Mei.
- **Giroscopio.** Activa sensores y calibra con el teléfono quieto. Mantén **Mantén para mover** e inclina el teléfono para dirigir. Un giro rápido de unos 90° a la derecha levanta la caja mientras mantengas la posición. Un giro equivalente a la izquierda la baja. Suelta el mando y toca **Luces** o **Sonido** para alternar cada auxiliar. El botón muestra el estado cuando la ESP lo reporta.

El primer acceso autorizado a una unidad activa el seguimiento WSS del gemelo. El widget puede moverse sobre los paneles de Gestos, Giroscopio y Fausto.IA. El mando de sensores o cámara se desarma al salir del panel, al perder la lectura o ante pérdida de conexión. Las órdenes reales se resuelven con el catálogo y pasan por el mismo controlador de CONTROL que el joystick. La cámara se procesa en el navegador con Hand Landmarker. Sus archivos se cargan al encender la cámara.

## Contratos

- Unidad de referencia 01. [API HTTPS y Swagger](https://vehiculo-iot.34-225-114-88.sslip.io/docs).
- Ruta WSS protegida wss://vehiculo-iot.34-225-114-88.sslip.io/ws/vehiculos/1. El navegador abre la sesión mediante los subprotocolos iot.v1 y auth.<token temporal>. Usa el token de la propia sesión para observar con un cliente independiente.
- Los eventos movimiento_individual y demo_movimiento llevan la orden, la unidad y el estado registrado. El estado inicial informa el estado anterior. La cinemática empieza con eventos posteriores al armado y válidos para el catálogo. Se descartan duplicados, unidades distintas y eventos viejos. El reloj del navegador debe estar sincronizado para la ventana de validez de cinco segundos.
- El firmware fija un máximo de 500 ms para el pulso individual. Las renovaciones autorizadas extienden el movimiento. En un recorrido se usa su duración declarada sin sumar la pausa. Se registra el tiempo entre la recepción y el envío del primer fotograma al renderer.
- La cámara, giro, posición y ángulo de caja son estimados. El evento auxiliares aporta los estados de salida que reporta la ESP, lo que tiene prioridad sobre la estimación. El sonido se representa como estado en la interfaz.
- El historial existente sigue leyendo RDS. El visor muestra los eventos que recibe de la API.

| Código de firmware | Comando | Representación |
| --- | --- | --- |
| 1 | AVANZAR | Traslación y giro de ruedas hacia delante |
| 2 | RETROCEDER | Traslación y giro de ruedas hacia atrás |
| 3 | GIRAR_IZQUIERDA | Eje delantero a la izquierda, arco y ruedas diferenciales |
| 4 | GIRAR_DERECHA | Eje delantero a la derecha, arco y ruedas diferenciales |
| 5 | SUBIR_CAJA | Eleva la caja y extiende ambos pistones |
| 6 | BAJAR_CAJA | Baja la caja y retrae ambos pistones |
| 7 | ALTERNAR_LUCES | Cambia la emisión de faros y luces traseras |
| 8 | ALTERNAR_SONIDO | Cambia el indicador de sonido |
| 9 | DETENER | Termina la animación activa y centra la dirección |

La tabla toma los códigos de [protocolo.h](../../../firmware/MAQUINA_CARGA_WSS/protocolo.h). Al recibir un evento, el gemelo contrasta el ID y el código contra el catálogo de la unidad.

## Modelo y OpenSCAD

La geometría web es procedural en Three.js con materiales PBR. El modelo tiene 10 292 triángulos. Agrupa superficies por material dentro de cada pieza, sin texturas externas. El visor y su motor se cargan al abrir por primera vez Monitoreo. El archivo resultante ocupa unos 619 kB, aproximadamente 157 kB comprimidos con gzip. El visor ajusta la resolución al tamaño de pantalla y reduce el coste de las sombras cuando el navegador renderiza por software.

Las referencias fotográficas orientaron la parrilla al frente, los paneles oscuros de la caja, la silueta amarilla, los cuatro neumáticos, las barandas, los dos pistones y la cabina desplazada a un costado. La bandeja superior forma parte del volquete y se eleva con él. Mei Mei está dentro de la cabina y tiene gorro y patita levantada.

| Vista | Detalles reproducidos |
| --- | --- |
| Frontal | Rótulo LIAN XING, parrilla horizontal, faros y parachoques |
| Lateral de cabina | Ventana, escalera, baranda y placa LX |
| Lateral de motor | Depósito cilíndrico, escape y ruedas con cubos amarillos |
| Posterior | Travesaño, luces y refuerzos bajo la caja |
| Superior | Interior de la caja y visera amarilla |
| Caja elevada | Pivote trasero y pistones telescópicos |

| Medida | Modelo con escala provisional | Medida física | Desviación |
| --- | ---: | --- | --- |
| Longitud total | 300 mm | Pendiente | Pendiente |
| Ancho total | 172.1 mm | Pendiente | Pendiente |
| Altura con caja abajo | 145.7 mm | Pendiente | Pendiente |
| Distancia entre ejes | 153.1 mm | Pendiente | Pendiente |
| Diámetro exterior de una rueda | ≈81 mm | Pendiente | Pendiente |
| Ángulo máximo de la caja | ≈58° | Pendiente | Pendiente |

La longitud base de 300 mm sirve para previsualizar y se puede reemplazar por la medida real en el archivo de OpenSCAD. El resto son proporciones estimadas. Para comparar cada cota usa abs(modelo − real) / real × 100. Las velocidades también requieren calibración con el equipo.

Abre [maquina-de-carga.scad](maquina-de-carga.scad) en OpenSCAD. Ajusta longitud_mm, angulo_caja y angulo_ruedas, selecciona una pieza o el montaje completo y pulsa F5. El SCAD se genera con primitivas nativas desde las mismas definiciones geométricas que usa la web.

## Archivos y verificación

- [truck-model.js](../../assets/twin/truck-model.js) define las piezas y su jerarquía. [twin-stage.js](../../assets/twin/twin-stage.js) prepara la escena, cámara y luz.
- [twin-motion.js](../../assets/js/domain/twin-motion.js) valida eventos y calcula la pose. [twin-panel.js](../../assets/js/components/twin-panel.js) conecta la UI a las fuentes existentes.
- [twin.test.js](../../tests/twin.test.js) cubre límites, direcciones, caducidad, desconexión lógica, STOP, duplicados, validación de catálogo y articulaciones.

Desde la raíz:

    node docs/assets/twin/export-scad.mjs
    cd docs
    pnpm.cmd install --frozen-lockfile --ignore-scripts
    pnpm.cmd build:twin
    pnpm.cmd test

Las 77 pruebas automatizadas pasaron. En Chromium con SwiftShader se midieron aproximadamente 8 fotogramas por segundo a 1440 × 900 y 25 a 390 × 844 durante el ensayo de animación. Estas cifras corresponden al navegador sin aceleración de hardware. Para completar la verificación física, registra las cotas, comprueba el rendimiento en el teléfono y prueba cada modalidad con WSS autenticado y la ESP desconectada. Antes de una prueba con el vehículo conectado comprueba la parada local y el watchdog. Evita interpretar un evento de aceptación como movimiento medido.

La plataforma de la materia recibe únicamente los enlaces al repositorio, a Pages y las conclusiones.
