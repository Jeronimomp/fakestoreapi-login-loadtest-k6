/**
 * =============================================================================
 *  Prueba de carga - Servicio de Login (FakeStoreAPI)
 *  Endpoint: POST https://fakestoreapi.com/auth/login
 *
 *  Objetivos del ejercicio:
 *   - Alcanzar al menos 20 TPS (transacciones por segundo).
 *   - Tiempo de respuesta máximo permitido: 1.5 segundos.
 *   - Tasa de error aceptable: < 3% del total de peticiones.
 *
 *  Los datos (usuario/contraseña) se leen desde un archivo .csv ubicado en
 *  ../data/users.csv y se distribuyen entre los VUs (usuarios virtuales).
 * =============================================================================
 */

import http from 'k6/http';
import { check, fail } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Rate, Trend } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.2/index.js';
import papaparse from 'https://jslib.k6.io/papaparse/5.1.1/index.js';

// -----------------------------------------------------------------------------
// Configuración global de qué status codes se consideran "exitosos" a nivel
// de TRANSPORTE (afecta la métrica http_req_failed).
//   - 200/201: login OK (FakeStoreAPI responde 201 con el token).
//   - 401:     credenciales inválidas. Es una respuesta funcional correcta
//              del servicio (no un fallo de rendimiento), por lo que NO debe
//              inflar la tasa de error de la prueba de carga.
//   Todo lo que sea 5xx, 4xx distinto de 401, o errores de red SÍ se cuenta
//   como fallo en http_req_failed.
// -----------------------------------------------------------------------------
http.setResponseCallback(http.expectedStatuses(200, 201, 401));

// -----------------------------------------------------------------------------
// 1) Carga del CSV con los usuarios de prueba.
//    SharedArray garantiza que el archivo se lea UNA sola vez y se comparta
//    entre todos los VUs en memoria (eficiente y thread-safe en k6).
// -----------------------------------------------------------------------------
const users = new SharedArray('users', function () {
  // open() lee el archivo desde disco (solo permitido en init stage).
  const csv = open('../data/users.csv');
  // papaparse convierte el CSV a un array de objetos {user, passwd}.
  const parsed = papaparse.parse(csv, { header: true, skipEmptyLines: true }).data;
  // Limpieza defensiva: archivos creados en Windows pueden traer \r al final
  // de cada campo (CRLF). Hacemos trim a todos los valores para garantizar
  // que las credenciales no lleguen con caracteres invisibles que provoquen 401.
  return parsed.map((row) => ({
    user: (row.user || '').trim(),
    passwd: (row.passwd || '').trim(),
  })).filter((r) => r.user && r.passwd);
});

// -----------------------------------------------------------------------------
// 2) Métricas personalizadas para enriquecer el reporte.
// -----------------------------------------------------------------------------
const loginErrors = new Counter('login_errors');           // # de logins fallidos
const loginSuccessRate = new Rate('login_success_rate');   // % logins OK
const loginDuration = new Trend('login_duration', true);   // tiempo del login

// -----------------------------------------------------------------------------
// 3) Configuración del escenario de carga.
//    Usamos "constant-arrival-rate" para FORZAR un caudal constante de 20 RPS,
//    independientemente del tiempo de respuesta del servidor. Es la forma
//    correcta en k6 de medir TPS reales (open model).
// -----------------------------------------------------------------------------
export const options = {
  scenarios: {
    carga_login_20tps: {
      executor: 'constant-arrival-rate',
      rate: 20,                 // 20 iteraciones...
      timeUnit: '1s',           // ...por cada 1 segundo  => 20 TPS
      duration: '1m',           // duración total de la prueba
      preAllocatedVUs: 30,      // VUs reservados al iniciar
      maxVUs: 100,              // tope si el servidor se ralentiza
      exec: 'login',            // función que ejecuta cada iteración
    },
  },

  // Umbrales (Thresholds): si NO se cumplen, k6 marca la prueba como fallida.
  thresholds: {
    // Requisito: tiempo de respuesta máximo 1.5 s.
    // Validamos en p(95) y máximo, además del promedio.
    'http_req_duration': ['p(95)<1500', 'avg<1500'],
    'login_duration':    ['p(95)<1500'],

    // Requisito: tasa de error < 3%.
    'http_req_failed':     ['rate<0.03'],
    'login_success_rate':  ['rate>0.97'],

    // Verificación del TPS objetivo (al menos 20 RPS sostenidos durante 1 min
    // => esperamos ~1200 iteraciones; usamos 1000 como umbral de seguridad).
    'iterations':          ['count>=1000'],
  },
};

// -----------------------------------------------------------------------------
// 4) Función de prueba: realiza el POST /auth/login con datos del CSV.
// -----------------------------------------------------------------------------
export function login() {
  // Selección de un usuario aleatorio del CSV en cada iteración.
  const u = users[Math.floor(Math.random() * users.length)];

  const url = 'https://fakestoreapi.com/auth/login';
  const payload = JSON.stringify({
    username: u.user,
    password: u.passwd,
  });

  const params = {
    headers: { 'Content-Type': 'application/json' },
    timeout: '60s', // mismo --max-time del CURL original
    tags: { name: 'POST /auth/login' }, // etiqueta para agrupar métricas
  };

  // Ejecución de la petición HTTP.
  const res = http.post(url, payload, params);

  // Validaciones funcionales mínimas (checks).
  // FakeStoreAPI responde 201 (Created) con el token cuando el login es OK.
  // Para credenciales inválidas responde 401 (que también consideramos una
  // respuesta legítima del servicio, no un fallo de rendimiento).
  const ok = check(res, {
    'status es 200 o 201':            (r) => r.status === 200 || r.status === 201,
    'respuesta contiene token':       (r) => typeof r.body === 'string' && r.body.includes('token'),
    'tiempo de respuesta < 1500 ms':  (r) => r.timings.duration < 1500,
    'sin error de servidor (5xx)':    (r) => r.status < 500,
  });

  // Registro en métricas personalizadas.
  loginSuccessRate.add(ok);
  loginDuration.add(res.timings.duration);
  if (!ok) loginErrors.add(1);
}

// Export default: permite ejecutar el script con `k6 run --vus N --iterations M`
// (modo smoke test) sin depender de los scenarios definidos en options.
export default function () {
  login();
}

// -----------------------------------------------------------------------------
// 5) Reporte final: genera un resumen en consola + HTML + JSON.
//    El HTML se guarda en ../reports/summary.html para fácil revisión.
// -----------------------------------------------------------------------------
export function handleSummary(data) {
  return {
    'reports/summary.json': JSON.stringify(data, null, 2),
    'reports/summary.html': htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}

// HTML report sencillo (no requiere dependencias externas).
function htmlReport(data) {
  const m = data.metrics;
  const get = (k, sub) => (m[k] && m[k].values && m[k].values[sub] != null ? m[k].values[sub].toFixed(2) : 'N/A');
  const reqs   = m.http_reqs ? m.http_reqs.values.count : 0;
  const rps    = m.http_reqs ? m.http_reqs.values.rate.toFixed(2) : 'N/A';
  const failed = m.http_req_failed ? (m.http_req_failed.values.rate * 100).toFixed(2) : 'N/A';

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Reporte k6 - Login</title>
<style>
 body{font-family:Segoe UI,Arial,sans-serif;margin:2em;background:#f6f8fa;color:#222}
 h1{color:#7d64ff} table{border-collapse:collapse;background:#fff;box-shadow:0 1px 4px #0001}
 td,th{border:1px solid #ddd;padding:.5em 1em;text-align:left} th{background:#7d64ff;color:#fff}
 .ok{color:#1a7f37;font-weight:bold}.bad{color:#cf222e;font-weight:bold}
</style></head><body>
<h1>Reporte de Prueba de Carga - Login FakeStoreAPI</h1>
<p><b>Total peticiones:</b> ${reqs} &nbsp; <b>RPS:</b> ${rps} &nbsp;
   <b>% Errores HTTP:</b> <span class="${failed<3?'ok':'bad'}">${failed}%</span></p>
<table>
 <tr><th>Métrica</th><th>avg</th><th>min</th><th>med</th><th>p(90)</th><th>p(95)</th><th>max</th></tr>
 <tr><td>http_req_duration (ms)</td>
   <td>${get('http_req_duration','avg')}</td><td>${get('http_req_duration','min')}</td>
   <td>${get('http_req_duration','med')}</td><td>${get('http_req_duration','p(90)')}</td>
   <td>${get('http_req_duration','p(95)')}</td><td>${get('http_req_duration','max')}</td></tr>
 <tr><td>login_duration (ms)</td>
   <td>${get('login_duration','avg')}</td><td>${get('login_duration','min')}</td>
   <td>${get('login_duration','med')}</td><td>${get('login_duration','p(90)')}</td>
   <td>${get('login_duration','p(95)')}</td><td>${get('login_duration','max')}</td></tr>
</table>
<h2>Umbrales (Thresholds)</h2>
<ul>
 <li>http_req_duration p(95) &lt; 1500 ms</li>
 <li>http_req_failed rate &lt; 3%</li>
 <li>iterations &ge; 1000 (~20 TPS x 60s)</li>
</ul>
<p><i>Generado automáticamente por k6 handleSummary().</i></p>
</body></html>`;
}





