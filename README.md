# Cloud Price Tracker

Plataforma web distribuida en la nube para el monitoreo automatizado de precios en tiendas de comercio electrónico, visualización de tendencias históricas con detección de mínimo histórico y envío de alertas anti-spam en tiempo real ante caídas de precio.

Proyecto final de **Computación en la Nube** — Universidad Católica Boliviana "San Pablo" (Semestre 2-2026).

* **Aplicación en vivo (Amazon S3):** http://cloud-price-tracker-frontend.s3-website-us-east-1.amazonaws.com

---

## Arquitectura

```text
Usuario (Navegador Web)
   │
   ▼
Amazon S3 (Static Website Hosting — Angular 22 + Gráfico SVG)
   │
   │  REST API (HTTP :3000)                  Amazon EventBridge (Regla programada)
   ▼                                                  │  SSM Run Command (AWS-RunShellScript)
Amazon EC2 (t3.micro + 2 GB Swap + IAM Role) ◄────────┘
   ├── Contenedor Backend (Bun + Express + TypeScript — CRUD completo)
   └── Contenedor Worker  (Bun + Playwright / Chromium Headless)
          │
          ├──► Amazon DynamoDB (Tablas: PRODUCTOS, HISTORIAL_PRECIOS)
          ├──► Amazon S3       (/capturas/*.png — Evidencia visual)
          └──► Amazon SNS      (Topic: PriceTrackerAlerts -> Email anti-spam)
```

---

## Stack Tecnológico

* **Frontend:** Angular 22 (Signals, componentes modulares en `models/`, `services/` y `components/`, gráfico SVG interactivo de tendencia con mínimo histórico y controles para pausar/reanudar/eliminar), compilado con Bun y alojado en **Amazon S3**.
* **Backend:** Bun, Express, TypeScript y AWS SDK v3 (`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`).
* **Worker de Extracción:** Bun, Playwright v1.65.1 (Chromium headless) sobre `mcr.microsoft.com/playwright:v1.65.1-noble` con binario de Bun vía *multi-stage copy*. Extracción en cascada de 3 capas (JSON-LD, Meta Tags OpenGraph/Schema.org y selectores CSS), cierre automático de modales antes de capturar pantalla, detección de moneda (`BOB`, `USD`, `GBP`, `EUR`, `PEN`), subida de evidencias a **Amazon S3** y control anti-spam (`ultimo_precio_alertado`) sobre **Amazon SNS**.
* **Base de Datos:** Amazon DynamoDB en producción (`us-east-1`) y `amazon/dynamodb-local` + `dynamodb-admin` en desarrollo local.
* **Automatización Cloud:** Amazon EventBridge + AWS Systems Manager (SSM Run Command) ejecutando el contenedor Worker de forma programada en EC2 sin llaves SSH.
* **Contenedores y CI/CD:** Docker, Docker Compose (`docker-compose.yml` local con `healthcheck` / `docker-compose.prod.yml` producción), Amazon ECR (`linux/amd64`) y GitHub Actions (`ci.yml` + `deploy.yml`).

---

## Estructura del Repositorio

```text
cloud-price-tracker/
├── .github/workflows/
│   ├── ci.yml                  # CI: build Angular, check Backend y Dockerfiles (develop / main)
│   └── deploy.yml              # CD: push a ECR (amd64), deploy en EC2 vía SSH y sync S3 (main)
├── backend/
│   ├── src/
│   │   ├── config/dynamo.ts    # Cliente híbrido (local vs AWS IAM Role)
│   │   ├── controllers/        # CRUD completo de productos e historial
│   │   ├── routes/             # Rutas /api/productos
│   │   └── scripts/            # initTables.ts (creación de tablas locales)
│   └── Dockerfile              # Basado en oven/bun:1-alpine
├── worker/
│   ├── src/
│   │   ├── config/dynamo.ts    # Cliente híbrido (local vs AWS IAM Role)
│   │   ├── extraer.ts          # Motor Playwright 3 capas + cierre de modales + S3
│   │   └── index.ts            # Barrido de productos ACTIVOS + DynamoDB + SNS anti-spam
│   └── Dockerfile              # Playwright v1.65.1 + multi-stage copy de Bun
├── frontend/
│   ├── public/logo-tracker.svg # Logo vectorial del proyecto
│   └── src/app/                # Aplicación modular Angular 22 + gráfico SVG
├── docker-compose.yml          # Entorno local (DynamoDB Local + Admin + Backend + Worker)
└── docker-compose.prod.yml     # Entorno producción en EC2 (ECR + IAM Role + SNS + S3)
```

---

## Ejecución en Entorno Local

### Requisitos previos
* [Docker Desktop](https://www.docker.com/products/docker-desktop/)
* [Bun](https://bun.sh/)

### 1. Configurar variables de entorno locales
Crear los archivos `backend/.env` y `worker/.env` (ignorados por Git) definiendo `PORT`, `AWS_REGION`, `DYNAMODB_ENDPOINT`, `AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY` apuntando al contenedor `dynamodb-local`.

### 2. Levantar servicios con Docker Compose
```bash
docker compose up -d --build
```
* **API Backend:** `http://localhost:3000/health`
* **DynamoDB Admin UI:** `http://localhost:8001`

### 3. Crear tablas en DynamoDB Local (primera vez)
```bash
cd backend
bun install
bun run src/scripts/initTables.ts
```

### 4. Levantar Frontend Angular en desarrollo
```bash
cd frontend
bun install
bun run start
```
Disponible en `http://localhost:4200`.

### 5. Ejecutar barrido manual del Worker en Docker
```bash
docker compose up --build worker
```

---

## Endpoints de la API

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/health` | Estado del servicio backend |
| `POST` | `/api/productos` | Registra una nueva URL, precio objetivo y moneda en `PRODUCTOS` |
| `GET` | `/api/productos` | Lista todos los productos monitoreados |
| `GET` | `/api/productos/:id_historial/historial` | Retorna la serie temporal de precios y capturas desde `HISTORIAL_PRECIOS` |
| `PATCH` | `/api/productos/:id/estado` | Alterna el estado del producto entre `ACTIVO` y `PAUSADO` |
| `DELETE` | `/api/productos/:id` | Elimina el producto y limpia su historial en DynamoDB |

---

## Despliegue en AWS, Automatización y CI/CD

* **Integración Continua (`.github/workflows/ci.yml`):** Se ejecuta en cada `push` y `pull_request` hacia `develop` y `main`. Valida el build de Angular, compilación TypeScript del backend y construcción de las imágenes Docker.
* **Despliegue Continuo (`.github/workflows/deploy.yml`):** Se ejecuta en cada `push` a `main`:
  1. Compila y publica las imágenes `price-tracker-backend` y `price-tracker-worker` (`linux/amd64`) en **Amazon ECR**.
  2. Transfiere `docker-compose.prod.yml` a **Amazon EC2** y reinicia el contenedor `backend` con `set -e`. El servidor utiliza el IAM Role `PriceTrackerEC2Role` (`DynamoDB`, `S3`, `SNS`, `ECR` y `AmazonSSMManagedInstanceCore`) sin almacenar credenciales estáticas.
  3. Compila el frontend Angular y sincroniza `frontend/dist/frontend/browser` con **Amazon S3** preservando las capturas (`--delete --exclude "capturas/*"`).
* **Automatización Programada:** Una regla programada en **Amazon EventBridge** dispara periódicamente **AWS Systems Manager Run Command** (`AWS-RunShellScript`) sobre la instancia EC2 para ejecutar `docker compose -f /home/ubuntu/docker-compose.prod.yml run --rm worker`.

---

## Estimación de Costos Mensuales (AWS `us-east-1`)

| Servicio | Configuración | Producción / Mes | Free Tier |
| :--- | :--- | :---: | :---: |
| **EC2** | `t3.micro` (1 GB RAM + 2 GB Swap), 730 h/mes | $7.59 USD | $0.00 USD (12m) |
| **IPv4 Pública (VPC)** | 1 IPv4 pública asociada a EC2 ($0.005/h × 730 h) | $3.65 USD | $0.00 USD (750 h) |
| **EBS** | `20 GB gp3` | $1.60 USD | $0.00 USD (30 GB) |
| **DynamoDB** | On-Demand (< 1 GB, bajo tráfico) | $0.25 USD | $0.00 USD (25 GB) |
| **ECR** | Almacenamiento de 2 imágenes (~1.5 GB) | $0.15 USD | $0.10 USD (500 MB) |
| **S3** | Frontend estático + capturas PNG (< 100 MB) | $0.05 USD | $0.00 USD (5 GB) |
| **EventBridge + SSM** | Regla programada + SSM Run Command | $0.00 USD | $0.00 USD |
| **SNS** | Alertas por email (< 1,000/mes) | $0.00 USD | $0.00 USD (1,000) |
| **Total estimado** | **Arquitectura completa operando 24/7** | **~$13.29 USD / mes** | **~$0.10 USD / mes** |

---

## Integrantes

* **Menchaca Rivero Luis Andrés** — Infraestructura, Docker, AWS y CI/CD
* **Ali Tapia Kevin** — Backend API y Worker de Extracción
* **Lecoña Condori Elias Milan** — Frontend Angular
