# Prueba de Carga - Login FakeStoreAPI (k6)

Prueba de rendimiento (carga) del endpoint **`POST https://fakestoreapi.com/auth/login`** usando [k6](https://grafana.com/docs/k6/latest/), parametrizando los datos de entrada desde un archivo `.csv`.

## 🎯 Objetivos

| Requisito | Valor objetivo |
|---|---|
| Throughput | **≥ 20 TPS** |
| Tiempo de respuesta | **≤ 1.5 s** |
| Tasa de error | **< 3 %** |

## 🛠️ Tecnologías y versiones

| Herramienta | Versión utilizada |
|---|---|
| [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) | **v0.50.0** o superior |
| Node.js *(opcional, solo para `npm run`)* | **v18+** |
| Sistema operativo | Windows / Linux / macOS |
| Editor recomendado | VS Code / JetBrains IDEA con plugin k6 |

> El proyecto incluye `@types/k6` como dependencia de desarrollo solo para tener autocompletado/IntelliSense en el editor. **No se requiere `npm install` para ejecutar la prueba**.

## 📁 Estructura del proyecto

```
FakestoreApiPerformance/
├── data/
│   └── users.csv                # Datos parametrizados (usuario,contraseña)
├── scripts/
│   └── login-load-test.js       # Script principal de k6
├── reports/                     # Reportes generados (HTML/JSON) tras ejecutar
├── package.json
├── README.md
└── conclusiones.md
```

## ▶️ Instalación de k6

### Windows (Chocolatey)
```powershell
choco install k6
```

### Windows (winget)
```powershell
winget install k6 --source winget
```

### macOS
```bash
brew install k6
```

### Linux (Debian/Ubuntu)
```bash
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
  --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" \
  | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update && sudo apt-get install k6
```

Verifica la instalación:
```bash
k6 version
```

## 🚀 Ejecución de la prueba

Desde la raíz del proyecto:

```powershell
k6 run scripts/login-load-test.js
```

O usando los scripts npm:

```powershell
# Prueba completa (1 minuto, 20 TPS)
npm test

# Smoke test rápido (5 iteraciones con 1 VU, para validar el script)
npm run test:smoke

# Ejecución exportando métricas crudas a JSON
npm run test:json
```

## 📊 Reportes generados

Tras ejecutar la prueba se crean en la carpeta `reports/`:

- **`summary.html`** → Reporte visual (abrir en navegador).
- **`summary.json`** → Métricas resumen en JSON.
- **`raw.json`** *(solo con `npm run test:json`)* → Métricas crudas iteración por iteración.

## 🧪 Diseño del escenario de carga

El script usa el ejecutor **`constant-arrival-rate`** de k6, que es el modelo correcto para garantizar un **TPS sostenido**:

```js
scenarios: {
  carga_login_20tps: {
    executor: 'constant-arrival-rate',
    rate: 20,                // 20 iteraciones...
    timeUnit: '1s',          // ...por segundo  =>  20 TPS
    duration: '1m',          // duración: 1 minuto (~1200 requests)
    preAllocatedVUs: 30,
    maxVUs: 100,
  },
},
```

### Validaciones (Thresholds)

```js
thresholds: {
  'http_req_duration': ['p(95)<1500', 'avg<1500'],  // <= 1.5 s
  'http_req_failed':   ['rate<0.03'],                // < 3% de errores
  'iterations':        ['count>=1000'],              // ~20 TPS x 60s
}
```

Si **alguno** falla, k6 finaliza con código de salida **≠ 0** (útil para CI/CD).

### Parametrización desde CSV

El archivo `data/users.csv` se lee una sola vez en la fase `init` con `SharedArray` y se parsea con `papaparse`. Cada iteración elige un usuario al azar.

## 🧹 Limpieza / regeneración de reportes

Los reportes se sobreescriben en cada ejecución. Para borrarlos manualmente:
```powershell
Remove-Item reports\*.html, reports\*.json -ErrorAction SilentlyContinue
```
##  Repo GIT
-https://github.com/Jeronimomp/fakestoreapi-login-loadtest-k6.git

## 📌 Notas

- FakeStoreAPI es un servicio público y compartido: la latencia puede variar según la hora del día. Se recomienda repetir la prueba en distintos momentos.
- Para escenarios más exigentes (estrés, picos), modificar `rate`, `duration` o agregar nuevos `scenarios` en el script.

