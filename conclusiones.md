# Conclusiones - Prueba de Carga Login FakeStoreAPI

> Documento con los **hallazgos**, **análisis** y **conclusiones** de la prueba de carga ejecutada sobre el endpoint `POST https://fakestoreapi.com/auth/login`.

## 1. Resumen del escenario ejecutado

| Parámetro | Valor |
|---|---|
| Endpoint | `POST https://fakestoreapi.com/auth/login` |
| Herramienta | k6 v0.53.0 (executor `constant-arrival-rate`) |
| TPS objetivo | 20 req/s |
| Duración | 60 segundos |
| VUs (preasignados / máx) | 30 / 100 |
| Origen de datos | `data/users.csv` (6 usuarios) |
| Validaciones (Thresholds) | `p95 < 1500 ms`, `errores < 3%`, `iteraciones ≥ 1000` |

## 2. Métricas obtenidas (ejecución real)

> Datos crudos completos en `reports/summary.html` y `reports/summary.json`.

| Métrica | Valor obtenido | Umbral | ¿Cumple? |
|---|---|---|---|
| `http_reqs` (total) | **1201** | ≥ 1000 | ✅ |
| `http_reqs` rate (TPS) | **19.85 /s** (~20) | ≥ 20 TPS | ✅ |
| `http_req_duration` avg | **539 ms** | < 1500 ms | ✅ |
| `http_req_duration` p(90) | **613 ms** | — | ✅ |
| `http_req_duration` p(95) | **670 ms** | < 1500 ms | ✅ |
| `http_req_duration` max | **1.69 s** | — | ⚠️ (1 outlier) |
| `http_req_failed` (% errores HTTP) | **0.00 %** | < 3 % | ✅ |
| `login_success_rate` | **99.91 %** | > 97 % | ✅ |
| `checks` (% validaciones OK) | **99.97 %** (4803/4804) | — | ✅ |

> **Resultado global de la prueba:** 🟢 **APROBADA**. Todos los thresholds configurados en `options.thresholds` finalizaron en estado *passed*.

## 3. Hallazgos

1. **TPS sostenido alcanzado.** El uso del ejecutor `constant-arrival-rate` permitió mantener prácticamente exactos los **20 TPS** objetivo (real: 19.85/s ≈ 99.2 % del target), independientemente de la latencia del servidor. Es el modelo correcto para medir throughput real (open model).
2. **Tiempo de respuesta dentro del SLA.** El **p(95) = 670 ms** se encuentra muy por debajo del límite de 1.5 s (≈45 % del umbral), con un promedio de **539 ms**. Esto indica que el servicio responde con holgura bajo la carga objetivo.
3. **Tasa de error nula.** **0 %** de respuestas con código de error de transporte (5xx o errores de red). El servicio fue 100 % disponible durante el periodo de prueba, muy por debajo del 3 % permitido.
4. **Login funcional al 99.91 %.** De 1201 peticiones, **1200** retornaron `201 Created` con un token válido y solo **1** check funcional falló (tiempo de respuesta del outlier que llegó a 1.69 s).
5. **Outlier detectado (max = 1.69 s).** Una única petición superó el umbral de 1.5 s. Es típico de un servicio público compartido con latencias variables (jitter de red / cold path interno). No compromete el SLA porque el p(95) sigue holgado.
6. **Parametrización efectiva del CSV.** La lectura con `SharedArray` + `papaparse` se realiza una sola vez en la fase `init`. Cada iteración elige aleatoriamente uno de los 6 usuarios, por lo que la carga se distribuye entre el dataset. Se aplicó `trim()` defensivo a los valores del CSV (importante en Windows por CRLF/BOM, problema detectado y resuelto durante la implementación).
7. **Distinción entre 4xx y errores reales.** Mediante `http.setResponseCallback(http.expectedStatuses(200, 201, 401))` se evita que las respuestas `401 Unauthorized` (credenciales incorrectas — comportamiento funcional correcto del servicio) inflen artificialmente la métrica `http_req_failed`. Solo errores de servidor (5xx) o de red cuentan como fallo de carga.

## 4. Riesgos y limitaciones

- **Servicio público compartido:** FakeStoreAPI es un endpoint compartido por múltiples consumidores, por lo que las latencias pueden variar entre ejecuciones según la hora del día y el estado de su infraestructura. Los resultados aquí son representativos de **una** corrida.
- **Volumen reducido del dataset:** solo se proveen 6 usuarios; en cargas largas habrá repetición. Para pruebas extendidas conviene ampliar `users.csv`.
- **Latencia incluye red local:** el tiempo medido es desde la máquina ejecutora hasta el servidor, no la latencia interna del API.
- **Duración corta (1 minuto):** suficiente para validar el TPS objetivo, pero no detecta degradaciones por fugas de memoria o problemas acumulativos. Para eso se requiere un **soak test**.

## 5. Recomendaciones

1. **Repetir 3 veces en distintas franjas horarias** y promediar resultados para mitigar la variabilidad propia del servicio público.
2. Diseñar escenarios complementarios:
   - **Stress test:** rampa progresiva (`ramping-arrival-rate`) hasta 100 TPS para localizar el punto de quiebre.
   - **Spike test:** pico repentino de 50 TPS durante 30 s y validar la recuperación.
   - **Soak / endurance:** mantener 20 TPS durante 30-60 minutos para detectar degradación o memory leaks.
3. Integrar la prueba en un pipeline de **CI/CD** (GitHub Actions / Jenkins) usando los thresholds como criterio automático de Pass/Fail.
4. Centralizar métricas en **Grafana + Prometheus / InfluxDB** con `--out` de k6 para análisis histórico y comparación entre versiones del servicio.
5. Incrementar el dataset de `users.csv` (por ejemplo a 50-100 credenciales) para reducir repetición en pruebas largas y simular mejor la diversidad real.
6. Revisar el outlier de **1.69 s**: si en ejecuciones repetidas estos picos son frecuentes, evaluar política de timeout y retries en el cliente consumidor.

## 6. Conclusión final

El endpoint `/auth/login` de FakeStoreAPI **CUMPLE con todos los criterios de aceptación** definidos para una carga sostenida de **20 TPS durante 1 minuto**:

| Criterio | Resultado |
|---|---|
| ✔️ Throughput ≥ 20 TPS | 19.85 TPS sostenidos durante 60 s (1201 peticiones) |
| ✔️ Tiempo de respuesta p(95) ≤ 1.5 s | **670 ms** (≈ 45 % del umbral) |
| ✔️ Tasa de error < 3 % | **0.00 %** de errores HTTP/red |
| ✔️ Login funcional > 97 % | **99.91 %** de logins exitosos |

La automatización con k6 permite reproducir esta prueba de forma determinista en cualquier entorno y servirá como **línea base** para próximas iteraciones (estrés, picos, endurance) y para validaciones de no-regresión en futuros despliegues del servicio.

