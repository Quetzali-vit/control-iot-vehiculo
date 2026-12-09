# Gemelo 3D · Tabla de medidas y desviaciones (práctica 5.4)

Estado: **PENDIENTE DE MEDIR**. Todas las medidas del modelo son supuestos
(`supuesto: true` en `assets/js/gemelo/twin-config.js`). No son medidas de la unidad física.

Cómo llenarla:
1. Mide la excavadora apagada, con regla o flexómetro, en centímetros.
2. Escribe el valor en la columna «Real» y en `MEDIDAS_CM` de `twin-config.js` (cambia `supuesto` a `false`).
3. Mide lo mismo en el modelo (cuadrícula del suelo = 10 cm) y anota «Virtual».
4. Error relativo = |virtual − real| / real × 100. Meta orientativa: ≤ 5 %.

| Medida | Clave en twin-config.js | Real (cm) | Virtual (cm) | Error % | Notas |
|---|---|---|---|---|---|
| Largo de oruga | largoOruga | | 30.0 | | |
| Ancho de oruga | anchoOruga | | 5.5 | | |
| Alto de oruga | altoOruga | | 7.0 | | |
| Separación entre orugas (centro a centro) | separacionOrugas | | 17.0 | | se usa en ω = (vR − vL) / separación |
| Altura del plano de giro | alturaGiro | | 9.5 | | |
| Largo de plataforma | largoPlataforma | | 22.0 | | |
| Ancho de plataforma | anchoPlataforma | | 19.0 | | |
| Alto de plataforma | altoPlataforma | | 6.5 | | |
| Cabina (largo × ancho × alto) | largoCabina / anchoCabina / altoCabina | | 8.5 × 7.5 × 9.0 | | |
| Pasador del brazo (frente / alto) | pasadorBrazoX / pasadorBrazoY | | 6.5 / 3.0 | | |
| Brazo principal (pasador a pasador) | brazoPrincipal | | 24.0 | | |
| Brazo secundario (pasador a pasador) | brazoSecundario | | 15.0 | | |
| Cucharón (largo × ancho) | largoCucharon / anchoCucharon | | 7.0 × 8.0 | | |
| Dientes del cucharón | dientesCucharon | | 4 | | |
| Ruedas por oruga | ruedasPorOruga | | 5 | | |

## Articulaciones

| Unión | Nodo | Eje | Pose inicial | Mín | Máx | Velocidad | ¿Motor? | Medido |
|---|---|---|---|---|---|---|---|---|
| Plataforma | turret_pivot | Y | 0° | continuo | continuo | 30 °/s | sí | no |
| Brazo principal | boom_pivot | Z | 24° | 20° (cucharón al ras del suelo) | 48° | 14 °/s | sí | no |
| Brazo secundario | stick_pivot | Z | −78° | fijo | fijo | — | **por confirmar** | no |
| Cucharón | bucket_pivot | Z | −30° | fijo | fijo | — | **por confirmar** | no |
| Orugas | track_left / track_right | — | — | — | — | 0.12 m/s | sí | no |

## Calibración de velocidades (prueba F)

| Comando | Duración (s) | Medido en la unidad | Velocidad calculada | Valor en el modelo |
|---|---|---|---|---|
| AVANZAR | 4 | distancia: | | 0.12 m/s |
| GIRAR_IZQUIERDA | 4 | ángulo: | | ω = 0.24 / sep |
| CABINA_DERECHA | 4 | ángulo: | | 30 °/s |
| SUBIR_BRAZO | 4 | ángulo: | | 14 °/s |

Sin sensores, la pose del gemelo es **estimada**: no se afirma coincidencia angular exacta.
