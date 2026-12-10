# Cloud Price Tracker

Plataforma web multiusuario desplegada en la nube para el monitoreo automatizado de precios en tiendas de comercio electrónico, visualización de tendencias históricas con rangos temporales e historial paginado, y envío de alertas privadas por correo ante ofertas y cambios reales de precio (subas o bajas).

Proyecto final de **Computación en la Nube** — Universidad Católica Boliviana "San Pablo" (Semestre 2-2026).

* **Aplicación en vivo (Amazon S3):** http://cloud-price-tracker-frontend.s3-website-us-east-1.amazonaws.com

---

## Arquitectura

```text
Usuarios (Navegador Web + Sesión JWT)
   │
   ▼
Amazon S3 (Static Website Hosting — Angular 22 + Gráfico SVG)
   │
   │  REST API (HTTP :3000 + Bearer JWT)     Amazon EventBridge (Regla programada)
   ▼                                                  │  SSM Run Command (AWS-RunShellScript)
Amazon EC2 (t3.micro + 2 GB Swap + IAM Role) ◄────────┘
   ├── Contenedor Backend (Bun + Express + TS — Auth JWT + CRUD aislado por usuario)
   └── Contenedor Worker  (Bun + Playwright / Chromium Headless)
          │
          ├──► Amazon DynamoDB (Tablas: USUARIOS, PRODUCTOS, HISTORIAL_PRECIOS)
          ├──► Amazon S3       (/capturas/*.png — Evidencia visual)
          └──► Amazon SNS      (Topic: PriceTrackerAlerts + Filter Policies por usuario)
```

---

## Stack Tecnológico

* **Frontend:** Angular 22 (Signals, componentes standalone en `models/`, `services/`, `interceptors/`, `utils/` y `components/`, acceso multiusuario con interceptor HTTP JWT, buscador de productos por nombre o tienda, gráfico SVG interactivo con selector de rangos `24H`/`7D`/`30D`/`Todo` y cursor de lectura, historial filtrado por cambios con paginación y controles para pausar/reanudar/eliminar), compilado con Bun y alojado en **Amazon S3**.
* **Backend:** Bun, Express, TypeScript, `jsonwebtoken`, `Bun.password` y AWS SDK v3 (`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-sns`). Gestiona cuentas en `USUARIOS`, firma tokens JWT de 7 días, suscribe correos en SNS con `FilterPolicy` por `usuario_email` y aísla los endpoints CRUD por usuario autenticado.
* **Worker de Extracción:** Bun, Playwright v1.65.1 (Chromium headless) sobre `mcr.microsoft.com/playwright:v1.65.1-noble` con binario de Bun vía *multi-stage copy*. Extracción en cascada de 3 capas (JSON-LD, Meta Tags OpenGraph/Schema.org y selectores CSS), cierre automático de modales antes de capturar pantalla, detección de moneda (`BOB`, `USD`, `GBP`, `EUR`, `PEN`), subida de evidencias a **Amazon S3** y regla híbrida de notificaciones sobre **Amazon SNS** etiquetadas con `MessageAttributes.usuario_email` (alerta de oferta en primera lectura si cumple el objetivo, y alertas diferenciadas de `Oferta`, `Baja` o `Aumento` únicamente cuando el precio cambia respecto a la lectura anterior).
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
│   │   ├── controllers/        # Autenticación JWT + CRUD aislado de productos e historial
│   │   ├── middlewares/        # Verificación de token Authorization: Bearer
│   │   ├── routes/             # Rutas /api/auth y /api/productos
│   │   └── scripts/            # initTables.ts (creación de USUARIOS, PRODUCTOS e HISTORIAL_PRECIOS)
│   └── Dockerfile              # Basado en oven/bun:1-alpine
├── worker/
│   ├── src/
│   │   ├── config/dynamo.ts    # Cliente híbrido (local vs AWS IAM Role)
│   │   ├── extraer.ts          # Motor Playwright 3 capas + cierre de modales + S3
│   │   └── index.ts            # Barrido de productos ACTIVOS + DynamoDB + SNS por usuario
│   └── Dockerfile              # Playwright v1.65.1 + multi-stage copy de Bun
├── frontend/
│   ├── public/logo-tracker.svg # Logo vectorial del proyecto
│   └── src/app/                # Aplicación modular Angular 22 (auth, buscador, gráfico SVG, paginación)
├── docker-compose.yml          # Entorno local (DynamoDB Local + Admin + Backend + Worker)
└── docker-compose.prod.yml     # Entorno producción en EC2 (ECR + IAM Role + SNS + S3)
```

---

## Ejecución en Entorno Local

### Requisitos previos
* [Docker Desktop](https://www.docker.com/products/docker-desktop/)
* [Bun](https://bun.sh/)

### 1. Configurar variables de entorno locales
Crear los archivos `backend/.env` y `worker/.env` (ignorados por Git) con las variables locales requeridas para el puerto, región AWS, endpoint de DynamoDB Local, credenciales locales de desarrollo y clave de firma JWT.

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
DYNAMODB_ENDPOINT=http://localhost:8000 bun run src/scripts/initTables.ts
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

| Método | Ruta | Auth | Descripción |
| :--- | :--- | :---: | :--- |
| `GET` | `/health` | Pública | Estado del servicio backend |
| `POST` | `/api/auth/register` | Pública | Registra un usuario en `USUARIOS`, suscribe su correo a SNS con `FilterPolicy` y retorna JWT |
| `POST` | `/api/auth/login` | Pública | Valida credenciales (`Bun.password`) y retorna token JWT (7 días) |
| `POST` | `/api/productos` | JWT | Registra una nueva URL, precio objetivo y moneda asociada al usuario autenticado |
| `GET` | `/api/productos` | JWT | Lista únicamente los productos monitoreados del usuario autenticado |
| `GET` | `/api/productos/:id_historial/historial` | JWT | Retorna la serie temporal de precios y capturas del producto verificado |
| `PATCH` | `/api/productos/:id/estado` | JWT | Alterna el estado del producto entre `ACTIVO` y `PAUSADO` |
| `DELETE` | `/api/productos/:id` | JWT | Elimina el producto y limpia su historial en DynamoDB |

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
