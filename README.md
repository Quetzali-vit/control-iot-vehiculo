# Control IoT · Retroexcavadora

> **Práctica 4.3:** el sitio ahora tiene tres módulos — CONTROL, MONITOREO y **ADMINISTRACIÓN** — con inicio de sesión y tres roles (Administrador, Comprador e Invitado). Ver la sección [ADMINISTRACIÓN (práctica 4.3)](#administración-práctica-43).

Aplicación web de **CONTROL** (práctica 4.1) y **MONITOREO** (práctica 4.2) para el vehículo IoT, en un solo sitio y un solo repositorio, con diseño de consola nocturna tipo gamepad. CONTROL tiene los tres indicadores de conexión, un panel de estado, dos joysticks táctiles (tracción a la izquierda; brazo y cabina a la derecha), botones con el resto del catálogo real, un DETENER prioritario al centro, DEMO con cancelación y registro de acciones. MONITOREO muestra el último movimiento reportado y los diez movimientos individuales persistidos en Amazon RDS, actualizados en tiempo real por WebSocket. Consume la API FastAPI ya publicada en AWS (HTTPS y WSS) y se publica solo en **GitHub Pages**.

- Página publicada: `https://quetzali-vit.github.io/control-iot-vehiculo/` 
- API: `https://quetzali-iot.duckdns.org` · Swagger: `https://quetzali-iot.duckdns.org/docs`
- WebSocket: `wss://quetzali-iot.duckdns.org/ws/vehiculos/1`

> Esta etapa no conecta el ESP32. «WebSocket en línea» indica la conexión del **navegador** con el servidor, no la del vehículo físico.

## Arquitectura y flujo de datos

```
 Navegador (GitHub Pages: HTML5 + CSS3 + Bootstrap 5 + JS modules)
   │
   │  joystick / botones / DEMO ──► control/comandos.js ─┐   (un solo servicio de envío)
   │                                control/demo.js ─────┤
   │                                                     ▼
   │                                api/servicios.js → api/cliente-http.js (Fetch + async/await, timeout, errores)
   │                                                     │ HTTPS (CORS: solo el origen de GitHub Pages)
   ▼                                                     ▼
 ws/cliente-ws.js ◄── WSS ──  API FastAPI en Amazon EC2 ──► Amazon RDS (vehiculo_iot, 21 SP)
   │  eventos: estado_actual, movimiento, demo_inicio, demo_movimiento, demo_fin, demo_cancelada, demo_error, pong
   ├──────────────► monitoreo/monitor.js (4.2)
   │                  │  evento «movimiento» ──► GET /estado + GET /historial?limite=10 (persistencia confirmada)
   │                  │  eventos de DEMO ──────► solo la tarjeta; NO piden historial
   ▼                  ▼
 estado/store.js ──► ui/*.js (indicadores, botones, DEMO, registro, avisos, monitoreo)

 estado/salud.js ── GET / (servidor AWS) y GET /salud (diagnóstico de Amazon RDS) cada 20 s
```

Cada acción pasa por tres etapas que la interfaz muestra por separado: **Solicitado** → **Aceptado por API (201/202)** → **Evento WS recibido**. Ninguna de ellas confirma que el motor se haya movido.

## MONITOREO (práctica 4.2)

Segunda vista del mismo sitio, accesible desde la navegación inferior (**Control · Monitoreo · Registro**). No sustituye nada de CONTROL: reutiliza el mismo cliente REST, **la misma conexión WebSocket** y los mismos tres indicadores.

**Tarjeta de último movimiento.** Al abrir la aplicación se lee `GET /vehiculos/{id}/estado`; después cada evento WSS válido del mismo vehículo actualiza la tarjeta al instante, venga de CONTROL, de otra pestaña o de un cliente externo. La tarjeta dice de dónde vino el dato («Recibido por WebSocket» o «Leído de la API (REST)») y recuerda que es el **último estado reportado, no ejecución física confirmada**. Si no hay dato, muestra «Sin movimientos» y `—` en fecha y hora: nunca se inventan marcas temporales.

**Tabla de diez movimientos.** Sale de `GET /vehiculos/{id}/historial?limite=10`, ordenada del más reciente al más antiguo por `id_historial`. Un evento WSS **no se inserta directamente**: dispara una nueva consulta al historial confirmado (agrupando eventos seguidos en una sola petición, `MONITOREO_RESINC_MS`), así que en pantalla solo hay registros que Amazon RDS ya guardó. El número de fila es visual; que una fila salga de la pantalla no borra nada de la base de datos. El pie indica el total real (`total_registrados`).

**DEMO.** Los eventos `demo_movimiento` actualizan la tarjeta y se etiquetan como «paso de una DEMO: no entra al historial individual», pero **no** piden historial, porque el backend no los guarda como movimientos individuales. Comprobado: durante una DEMO completa la tabla no cambió.

**Orden y duplicados.** Cada petición lleva un sello creciente y se descarta la respuesta que llegue tarde, de modo que un GET viejo nunca sobrescribe información más nueva. Entre REST y WSS gana la marca temporal más reciente y, en empate, el evento WSS. Las consultas al historial nunca se solapan: si llega otro evento mientras una está en curso, se repite al terminar.

**Reconexión.** Cuando el WebSocket se recupera tras una caída, se vuelven a leer estado e historial por REST, porque pudieron perderse eventos. No hay polling del historial.

**Fechas.** El backend entrega las marcas en UTC sin sufijo de zona (`2026-11-13T04:01:46`); `utils/fechas.js` las interpreta como UTC y las muestra en la hora local del navegador. Un campo ausente se pinta `—`.

## Estructura del proyecto

```
control-iot-vehiculo/
├── index.html                 Estructura semántica, favicon, créditos al pie
├── README.md
├── .nojekyll                  GitHub Pages sirve los archivos tal cual
└── assets/
    ├── css/styles.css         Diseño de una sola pantalla (sin desplazamiento): celular, tableta y escritorio
    ├── js/
    │   ├── app.js             Arranque: crea y conecta los módulos
    │   ├── config.js          URL base, WSS, vehículo, mapeo de los joysticks, tiempos
    │   ├── api/
    │   │   ├── cliente-http.js  Fetch único: encabezados, timeout, JSON, errores HTTP/red
    │   │   └── servicios.js     Rutas reales de la API usadas por CONTROL
    │   ├── ws/cliente-ws.js   Sesión WSS real con reconexión y latido ping/pong
    │   ├── estado/
    │   │   ├── store.js       Estado de la interfaz (suscripción a cambios)
    │   │   └── salud.js       Indicadores de API AWS y Amazon RDS
    │   ├── control/
    │   │   ├── comandos.js    Coordinador de comandos: cola, duplicados, prioridad DETENER
    │   │   ├── demo.js        Iniciar, cancelar y seguir la DEMO
    │   │   └── joystick.js    Joystick con Pointer Events y teclado
    │   ├── monitoreo/
    │   │   └── monitor.js     (4.2) Carga REST, resincronización por WSS, orden y duplicados
    │   ├── ui/                Vista: indicadores, botones, DEMO, monitoreo, mensajes, clave
    │   └── utils/             DOM seguro (textContent), fechas UTC→local y mensajes de error
    ├── fonts/                 Barlow (OFL)
    ├── docs/
    │   ├── PRUEBAS.md         Casos de prueba y verificación WebSocket con Postman
    │   ├── CORS_BACKEND.md    Cómo habilitar CORS en la API
    │   └── cors-backend.patch Cambio exacto para el backend
    └── favicon.svg, favicon-32.png, apple-touch-icon.png
```

## Programación orientada a objetos

Todo el frontend está escrito con **clases de JavaScript (ES2022)**: no hay funciones sueltas, solo clases y constantes de configuración. Cada clase guarda su estado en **campos privados** (`#campo`), expone pocos métodos públicos y recibe sus dependencias por el constructor (inyección de dependencias), así que cada pieza se puede probar por separado.

| Capa | Clases |
|---|---|
| Arranque | `AplicacionControl` (acceso o plataforma, cierre de sesión), `Plataforma` (arma CONTROL / MONITOREO / ADMIN según el rol), `JoystickPlataforma` |
| Red | `ClienteHttp`, `ErrorApi`, `Servicios` (instancia única `servicios`), `ClienteWs` |
| Estado | `Store` (patrón observador), `Sesion` (`sesion`), `ContextoVehiculo` (`contexto`), `MonitorSalud` |
| Lógica | `CoordinadorComandos`, `ControlDemo`, `Joystick`, `Monitor` |
| Vista | `Indicadores`, `Mensajes`, `Botones`, `PanelDemo`, `VistaMonitoreo`, `PantallaAcceso`, `Cuenta`, `MisVehiculos`, `EditorDemos`, `VistaAdmin` |
| Gestos (5.1) | `PanelGestos`, `Camara`, `DetectorManos`, `MotorGestos`, `GeometriaMano`, `ControladorComandos`, `Leyenda` |
| Giroscopio (5.2) | `PanelGiroscopio`, `VistaGiroscopio`, `PantallaActiva`, `SensorManager`, `SimulatedSensorSource`, `VolanteEngine`, `GravityProjector`, `ShakeEngine`, `CommandController` |
| Voz con IA (5.3) | `PanelVoz`, `Oyente`, `ClienteVoz`, `ArmadorPlan`, `Calibracion`, `EjecutorVoz` |
| Compartido por gestos, giroscopio y voz | `AdaptadorCoordinador` (`assets/js/control/adaptador-coordinador.js`) |
| Utilidades | `Dom`, `Fechas`, `Errores` (métodos estáticos) |

Principios aplicados: **encapsulamiento** (campos y métodos `#privados`), **composición** (`Plataforma` se compone de los demás objetos), **observador** (las vistas se suscriben al `Store`), **instancia única** para sesión, contexto y servicios, y **adaptador** (`AdaptadorCoordinador` conecta los gestos con el mismo coordinador que usan los botones).

`pruebas/arnes.html` es un banco de pruebas que simula la API y el WebSocket, recorre la interfaz como USUARIO y como ADMIN y compara peticiones y textos con una referencia. Con él se comprobó que la versión orientada a objetos se comporta igual que la anterior.

## Contrato real de la API usado

| Uso | Método y ruta | Clave | Respuesta |
|---|---|---|---|
| Salud del servidor AWS | `GET /` | No | `{"estado":"Online"}` |
| Diagnóstico de Amazon RDS | `GET /salud` | No | 200 `{"mensaje"}` o 503 |
| Vehículo | `GET /vehiculos/{id}` | No | `VehiculoDetalle` |
| Último estado (4.2) | `GET /vehiculos/{id}/estado` | No | `EstadoRespuesta` |
| Historial (4.2) | `GET /vehiculos/{id}/historial?limite=10` | No | `HistorialRespuesta` |
| Catálogo | `GET /vehiculos/{id}/comandos` | No | lista de comandos |
| DEMO guardadas | `GET /vehiculos/{id}/demos` | No | lista de DEMO |
| ¿DEMO en curso? | `GET /vehiculos/{id}/demos/ejecucion` | No | `{"en_ejecucion"}` |
| Movimiento | `POST /vehiculos/{id}/movimientos` `{"codigo","origen"}` | Sí | 201 |
| Iniciar DEMO | `POST /vehiculos/{id}/demos/{id_demo}/ejecutar` | Sí | 202 |
| Cancelar DEMO | `POST /vehiculos/{id}/demos/cancelar` | Sí | 200 |

El joystick izquierdo usa `AVANZAR`, `RETROCEDER`, `GIRAR_IZQUIERDA` y `GIRAR_DERECHA`; el derecho usa `SUBIR_BRAZO`, `BAJAR_BRAZO`, `ABRIR_PALA` (se muestra como **Cabina derecha**) y `CERRAR_PALA` (**Cabina izquierda**), y `DETENER` es el botón central (todos se buscan por nombre en el catálogo y se configuran en `assets/js/config.js`). El resto de comandos del catálogo aparece como botones. El botón **Encender / apagar** alterna entre rojo (apagado) y verde (encendido) con una animación y un chip junto al estado; como el ESP32 también alterna, si se reinicia el vehículo la app puede quedar desfasada un toque. Solo hay un movimiento a la vez, así que mientras un joystick o un botón está en uso, los demás controles se bloquean (DETENER nunca) y se liberan al soltar, al terminar el movimiento (~2 s) o al pulsar DETENER. El botón de LUZ se oculta con `COMANDOS_OCULTOS` en `assets/js/config.js`. Cada movimiento se guarda en el historial con `origen = WEB-CONTROL`.

## ADMINISTRACIÓN (práctica 4.3)

Tercer módulo del **mismo** sitio y repositorio. CONTROL y MONITOREO siguen igual; lo que cambia es que ahora cada persona entra con su cuenta y la API decide qué puede ver y mover.

### Roles

| Rol | Cómo entra | Qué ve | Qué puede hacer |
|---|---|---|---|
| **Administrador** (la empresa) | Correo y contraseña | Control · Monitoreo · **Administración** · Registro | Dashboard, modelos, unidades, clientes, asignaciones, demos de fábrica y auditoría. Opera las unidades **sin dueño**; las vendidas solo las monitorea. |
| **Usuario** (comprador) | Correo y contraseña | Control · Monitoreo · **Mis vehículos** · Registro | Opera y monitorea **solo sus unidades**; crea y edita sus demos privadas y ejecuta las de fábrica. |
| **Invitado** (prospecto) | «Probar ahora» en el catálogo, sin cuenta | Control · Monitoreo · Registro | Unos minutos sobre **una** unidad de exhibición reservada en exclusiva, solo con comandos de movimiento y DETENER. |

El menú por rol es comodidad. **La seguridad real está en la API:** cada petición lleva el token de sesión y el servidor comprueba rol y propiedad de la unidad. Cambiar el id en la URL por el de otro comprador responde 404.

### Pantallas

- **Acceso:** iniciar sesión o elegir un modelo del catálogo público y «Probar ahora».
- **Cabecera:** nombre y rol, cerrar sesión y **selector de unidad** (el comprador ve solo las suyas; el Admin, el inventario con la marca «vendida (solo monitoreo)»). Al cambiar de unidad se cierra la suscripción WebSocket anterior y se recarga catálogo, demos, estado e historial.
- **Administración:** pestañas Dashboard (métricas reales), Unidades (alta con copia de comandos, estado comercial, asignación), Modelos, Clientes (alta y baja lógica), Demos (de fábrica) y Auditoría.
- **Mis vehículos:** las unidades del comprador y su editor de demos.
- **Editor de demos:** borrador con agregar, quitar, reordenar, comando, duración y pausa; muestra la duración total. **Guardar** persiste en Amazon RDS y **Cancelar** descarta. «Ejecutar en CONTROL» respeta la prioridad de DETENER.
- **Invitado:** franja con cuenta regresiva y «Terminar prueba». Al vencer, el servidor libera la unidad y le manda DETENER, y la página regresa al acceso.

### Módulos nuevos

```
assets/js/
├── estado/sesion.js      Token de sesión (usuario: localStorage; invitado: sessionStorage)
├── estado/contexto.js    Unidad seleccionada y aviso de cambio
├── ui/acceso.js          Login y catálogo público con «Probar ahora»
├── ui/cuenta.js          Cabecera de sesión, selector de unidad y cuenta regresiva
├── ui/admin.js           Vista ADMINISTRACIÓN
├── ui/mis-vehiculos.js   Vista «Mis vehículos»
└── ui/editor-demos.js    Editor de demos compartido
assets/css/administracion.css
```

`api/cliente-http.js` agrega `Authorization: Bearer <token>` a cada petición y, ante un 401, cierra la sesión. `ws/cliente-ws.js` abre `wss://…/ws/vehiculos/{id}?token=…`; con el cierre 4401 vuelve al acceso y con 4403/4404 no reintenta.

### Cuentas de demostración

Las crea `migraciones/003_datos_iniciales.sql` del backend: `admin@iot.com` (Administrador), `cliente@iot.com` y `cliente2@iot.com` (compradores). Las contraseñas iniciales están en ese script; cámbialas después de la primera entrada.

## Seguridad

- **Sin claves en el repositorio.** La antigua `X-API-Key` se retiró del código público: cada persona inicia sesión y recibe un token temporal y revocable. La clave quedó solo para el dispositivo (ESP32), en su firmware y en el `.env` del servidor.
- El token del Usuario vive en `localStorage` hasta que expira (8 h) o se cierra sesión; el del Invitado en `sessionStorage` y muere con la pestaña o al vencer la prueba. La contraseña nunca se guarda en el navegador.
- **CORS** se limita en el backend al origen `https://quetzali-vit.github.io` (ver `assets/docs/CORS_BACKEND.md`). CORS no es autenticación: la protección es la sesión más la autorización por unidad, en REST **y** en WebSocket.
- HTTPS y WSS siempre, sin contenido mixto. Bootstrap e iconos se cargan con integridad SRI.
- Los datos de la API se pintan con `textContent` (sin `innerHTML`), así que no hay inyección en el DOM.
- El navegador nunca se conecta a MySQL/RDS; RDS solo se informa a través de `GET /salud`.

## Ejecución local

Los módulos ES necesitan un servidor; no abras `index.html` con doble clic.

1. Abre la carpeta en **Visual Studio Code**.
2. Con la extensión **Live Server**, clic derecho en `index.html` → *Open with Live Server* (abre `http://127.0.0.1:5500`).
   También puedes usar la terminal: `python -m http.server 5500`.
3. Para que la API responda a `127.0.0.1:5500`, ese origen debe estar en `CORS_ORIGINS` del backend.

## Publicación en GitHub Pages

```bash
git init
git add .
git commit -m "feat: app de control IoT con joystick, DEMO e indicadores"
git branch -M main
git remote add origin https://github.com/Quetzali-vit/control-iot-vehiculo.git
git push -u origin main
```

En GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**. Después de 1 o 2 minutos aparece la URL `https://quetzali-vit.github.io/control-iot-vehiculo/`. El archivo `.nojekyll` evita que GitHub procese los archivos. Todas las rutas son relativas, así que funcionan en la subruta.

Commits sugeridos: estructura inicial · cliente REST · WebSocket e indicadores · joystick y botones · DEMO · estilos responsivos · README y pruebas.

## Personalización

- **Créditos:** cambia «Tu nombre completo» en el `<footer>` de `index.html`.
- **Vehículo:** ya no es fijo; se elige en el selector de la cabecera. `VEHICLE_ID_POR_DEFECTO` en `assets/js/config.js` solo indica cuál abrir la primera vez.

## Lista de verificación

- [ ] Sin claves, contraseñas ni datos de RDS en archivos públicos
- [ ] CORS del backend limitado a GitHub Pages (y localhost solo para desarrollo)
- [ ] Joystick envía un POST solo al cambiar de dirección y DETENER al soltar
- [ ] DETENER disponible siempre, también durante una DEMO (tecla Escape)
- [ ] No se pueden iniciar dos DEMO; durante la DEMO se bloquean joystick y botones
- [ ] Indicadores con texto, icono y color; RDS «Sin verificar» cuando no hay diagnóstico
- [ ] Foco visible, navegación con teclado (flechas o WASD en el joystick izquierdo, I J K L en el derecho, Escape detiene), áreas táctiles de 44 px o más
- [ ] Sin errores en la consola de DevTools en la versión publicada
- [ ] Favicon en la pestaña y créditos al pie en móvil y escritorio

## Nota sobre el ESP32

**4.3:** el WebSocket ya no acepta conexiones anónimas. El firmware del ESP32 debe conectarse a `wss://quetzali-iot.duckdns.org/ws/vehiculos/{id}?clave=<API_KEY del .env del servidor>` para seguir recibiendo los movimientos.

En la práctica 4.2 el vehículo físico no formaba parte de la validación. Si el ESP32 está conectado con el código de la etapa anterior, cada movimiento se detiene solo a los 2 s (`DURACION_MOVIMIENTO_MS`). Para que el carrito siga mientras mantienes un joystick, pon ese valor en `0`: la app ya envía DETENER al soltar.

## Control por gestos (integración de la práctica 5.1)

En la vista **Control** está el botón **«Gestos»**. Abre una ventana con la cámara que reconoce
gestos de ambas manos con MediaPipe Hand Landmarker y mueve el carrito **con la misma sesión y el
mismo vehículo** de CONTROL: no pide iniciar sesión otra vez.

- Los módulos vienen tal cual de la práctica 5.1
  ([practica-5-1-cv-iot](https://github.com/Quetzali-vit/practica-5-1-cv-iot)) y están en
  `assets/js/cv/`: cámara, detector, motor de gestos (puro), controlador seguro y leyenda.
- Los comandos salen por el **mismo coordinador que usa el joystick** (`AdaptadorCoordinador`), así
  aparecen en el registro de acciones, se correlacionan con el WebSocket y respetan DETENER prioritario.
- **Fuente exclusiva:** mientras la ventana está abierta tapa el joystick; al cerrarla o apagar la
  cámara se pide DETENER si había algo en marcha.
- Empieza en **simulación**. «Mover el carrito» solo se activa con cámara, calibración, catálogo
  listo, WebSocket en línea y sin DEMO; si algo de eso falla se desarma y hay que volver a activarlo.
- Para empezar o reanudar: **ambos puños**. Esc o DETENER paran el carrito.

## Control con giroscopio (integración de la práctica 5.2)

En la vista **Control** está el botón **«Giroscopio»**. Abre una ventana, a pantalla completa en el celular, donde el teléfono funciona como
**volante**: se mueve el carrito solo moviendo el teléfono, **con la misma sesión y el mismo vehículo**
de CONTROL (no pide iniciar sesión otra vez). Hay que abrir CONTROL en el navegador del teléfono (HTTPS).

| Movimiento del teléfono (horizontal) | Comando |
|---|---|
| Girar como volante a la izquierda / derecha | Girar izquierda / Girar derecha |
| Arriba del teléfono lejos de ti / hacia ti | Avanzar / Retroceder |
| Sacudir arriba / abajo | Subir brazo / Bajar brazo (pulso de 500 ms y DETENER) |
| Sacudir a la derecha / izquierda | Cabina derecha / Cabina izquierda (pulso de 500 ms y DETENER) |
| Teléfono recto, o fuera de horizontal | DETENER |

- Los motores vienen de la práctica 5.2
  ([practica-5-2-sensores-iot](https://github.com/Quetzali-vit/practica-5-2-sensores-iot)) y están en
  `assets/js/sensores/`: sensores, volante, sacudidas y árbitro (puros), más `PanelGiroscopio` (composición)
  y `VistaGiroscopio` (solo pinta). `PantallaActiva` evita que la pantalla se apague mientras se maneja.
- Los comandos salen por el **mismo coordinador** que el joystick y los gestos (`AdaptadorCoordinador`):
  en el registro de acciones aparecen como «desde giroscopio» y se correlacionan con el WebSocket.
- **Fuente exclusiva:** la ventana tapa el joystick; al cerrarla se apagan los sensores y, si algo se
  movía, se pide DETENER.
- Pasos: **Activar sensores** → teléfono horizontal, recto y quieto → **Calibrar** → **Mover el carrito**.
  Empieza en simulación; «Mover el carrito» solo se activa con sensores, calibración, catálogo listo,
  WebSocket en línea y sin DEMO. Una orden por transición, nunca una por lectura del sensor.
- **Encender / apagar** y **Sonido** son botones de un toque dentro de la ventana (usan los botones de
  CONTROL, así el estado de encendido es el mismo).
- En computadora aparece un **simulador** (deslizadores y botones de sacudida) para probar sin teléfono.
- Si en el teléfono un sentido sale al revés, se cambia `INVERTIR_GIRO`, `INVERTIR_INCLINACION` o
  `INVERTIR_CABINA` en `assets/js/sensores/config.js`.

## Control por voz (integración de la práctica 5.3)

En la vista **Control** está el botón **«Voz»** (junto a Gestos y Giroscopio). Abre una ventana, a pantalla
completa en el celular, para mover el carrito hablando.

- Usa la **misma sesión y el mismo carrito** de CONTROL: el token va al servicio de voz de la práctica 5.3
  (`POST https://quetzali-iot.duckdns.org/voice/interpret`, Groq: Whisper + chat). Las claves de la IA
  viven solo en el servidor.
- **Micrófono:** en Chrome, Edge y Safari el navegador reconoce la frase y basta decir la orden
  («avanza», «haz un cuadrado»); por dentro se le antepone «carrito». En navegadores sin reconocimiento
  se graba el audio (máx. 8 s) y hay que decir «carrito, …». También se puede **escribir** la orden.
- La IA **propone** y la persona confirma con **«Mover el carrito»** (la propuesta caduca a los 30 s).
  «Alto» / «detente» se obedece sin preguntar. Esc o **DETENER** cortan todo al momento.
- Entiende órdenes sueltas, las **rutinas fijas** de `rutinas.json` de la práctica 5.3 (bailar, saludar,
  cuadrado…) y lo que no está en el catálogo: la IA arma una **secuencia** con los movimientos del carrito.
  Los giros en grados se convierten con «Tiempo para girar 90°» (en la ventana, «Ajustar los giros»).
- Los comandos salen por el **mismo coordinador** (`AdaptadorCoordinador`, fuente «voz»): entre
  movimientos distintos se manda DETENER y una pausa corta, y al terminar, DETENER. Si se pulsa DETENER
  en CONTROL o se usa otro control, la secuencia se corta.
- Código: `assets/js/voz/` y `assets/css/voz.css`. El banco de pruebas (`pruebas/arnes.html`) simula el
  servicio de voz para probar sin la IA ni el carrito.

## Gemelo digital 3D (práctica 5.4)

Pestaña **Gemelo 3D** dentro de CONTROL. Usa la misma sesión, el mismo WebSocket y el mismo
coordinador de comandos; lo que ya existía no cambió. Three.js (0.170, por `importmap`) se descarga
solo al abrir la pestaña: si no carga, el resto de CONTROL sigue igual.

- **Modelo** (`twin-model.js`): grupos Three.js equivalentes a un GLB, con jerarquía
  `excavadora → chassis → track_left / track_right / turret_pivot → cabin / boom_pivot → stick_pivot → bucket_pivot`.
  Pivotes en los pasadores, materiales PBR, orugas con zapatas que avanzan, pistones entre anclajes.
  Las medidas están en centímetros en `twin-config.js`; mientras sean supuestos, la pantalla lo avisa.
  Tabla de trabajo: [docs/gemelo/MEDIDAS.md](docs/gemelo/MEDIDAS.md).
- **Cinemática** (`twin-motion.js`): movimiento continuo por delta de tiempo, acotado por la duración
  autorizada (4 s como el ESP32, o `duracion_ms` en las DEMO), los límites y STOP. Orugas:
  v = (vR + vL) / 2 y ω = (vR − vL) / separación.
- **Sincronización** (`twin-sync.js`): en REAL el modelo se mueve solo con eventos WSS válidos
  (`movimiento`, `demo_movimiento`, fin de DEMO) del vehículo elegido; ignora duplicados, eventos fuera
  de orden y vencidos. `estado_actual` no se reproduce. La pose siempre es **estimada** (no hay sensores).
- **Entradas** (`twin-inputs.js`): botones del gemelo, gestos (5.1), giroscopio (5.2) y voz (5.3) pasan por
  un controlador común: una entrada a la vez y STOP al cambiar.
  **DEMO** (predeterminado) solo mueve el simulador, sin peticiones físicas. **REAL** empieza desarmado;
  armarlo pide confirmación (autorización docente, zona despejada, parada local y watchdog). Si se pierde
  el WSS, se desarma solo, el modelo se detiene y se intenta STOP por REST.
- **Visor** (`twin-view.js`): luces, sombras, suelo con cuadrícula de 10 cm, OrbitControls (360° y zoom),
  pantalla completa, restablecer vista (solo cámara) y pose inicial del modelo (no mueve el carrito).
- `api-client.js` y `ws-client.js` de la práctica son los ya existentes `api/cliente-http.js` y `ws/cliente-ws.js`.

Pruebas: `node --test pruebas/gemelo.test.js`, o abrir `pruebas/gemelo.html` con el servidor local
(23 pruebas de cinemática, eventos WSS y entradas, con datos sintéticos).
