# MediChain EHR — Sistema de Gestión de Historiales Médicos con Hyperledger Fabric e IPFS

Prototipo funcional basado en una arquitectura híbrida **On-Chain / Off-Chain** para la gestión segura, interoperable y auditable de Historiales Médicos Electrónicos (EHR):

- **Capa Off-Chain (`ipfs/kubo:v0.43.2`)**: los documentos PDF médicos se cifran en memoria con **AES-256-GCM** en el Backend antes de almacenarse en IPFS, devolviendo un identificador criptográfico único (**CID**).
- **Capa On-Chain (`Hyperledger Fabric 2.5 LTS`)**: red permisionada (`Org1`, `Org2` y `Orderer`) con **Fabric CA** (certificados X.509 con atributo ABAC `rol`), **CouchDB** como *World State* y el contrato inteligente `ehr_cc` en Node.js desplegado en `mychannel`.
- **Capa de Aplicación**: Backend REST en **Node.js + Express** (`@hyperledger/fabric-gateway` + `fabric-ca-client`) y Portal Web en **React + Vite**.
- **Capa de Auditoría**: **Hyperledger Explorer + PostgreSQL** conectado en modo lectura a `peer0.org1.example.com` y `mychannel`.

---

## Usuarios Estándar (Demo)

> [!WARNING]
> **Solo para entorno local / demostración académica.** No utilizar estas contraseñas ni claves de prueba en producción.

### Portal Web (`http://localhost:5173`)

| Usuario (`id`) | Contraseña | Atributo X.509 (`rol`) | Rol en la Demo |
| :--- | :--- | :--- | :--- |
| `medico1` | `medico1pw` | `medico` | Médico autorizado (sube PDFs en CU1 y consulta con permiso en CU2) |
| `medico2` | `medico2pw` | `medico` | Médico sin permiso (demuestra bloqueo **"Acceso Denegado"** y auditoría) |
| `paciente1` | `paciente1pw` | `paciente` | Dueño del historial (consulta, otorga/revoca permisos y audita accesos) |

### Hyperledger Explorer (`http://localhost:8080`)

| Usuario | Contraseña | Configuración |
| :--- | :--- | :--- |
| `exploreradmin` | `exploreradminpw` | Definido en `explorer/connection-profile/test-network.template.json` |

---

## Puertos y URLs del Sistema

| Servicio / Componente | Contenedor / Proceso | Puerto(s) | URL de Acceso |
| :--- | :--- | :--- | :--- |
| **Frontend Web (React + Vite)** | Proceso Vite (`npm run dev`) | `5173` | http://localhost:5173 |
| **Backend API REST (Express)** | Proceso Node (`node src/server.js`) | `3000` | http://localhost:3000 |
| **Backend Healthcheck** | Endpoint `/api/health` | `3000` | http://localhost:3000/api/health |
| **Hyperledger Explorer** | `explorer.mynetwork.com` + `explorerdb.mynetwork.com` | `8080` | http://localhost:8080 |
| **IPFS Kubo (API + WebUI)** | `ipfs_node` (`ipfs/kubo:v0.43.2`) | `5001` (API), `4001` (P2P) | http://localhost:5001/webui |
| **Fabric CA** | `ca_org1`, `ca_org2`, `ca_orderer` | `7054`, `8054`, `9054` | — |
| **Fabric Peers** | `peer0.org1.example.com`, `peer0.org2.example.com` | `7051`, `9051` | — |
| **Fabric Orderer** | `orderer.example.com` | `7050` | — |
| **CouchDB (World State)** | `couchdb0`, `couchdb1` | `5984`, `7984` | http://localhost:5984/_utils |

---

## Estructura del Repositorio

```text
ehr-blockchain/
├── chaincode/                 # Smart Contract ABAC en Node.js (ehr_cc)
├── backend/                   # API REST Express + Fabric Gateway SDK + AES-256-GCM
├── frontend/                  # Portal Web en React + Vite (puerto 5173)
├── explorer/                  # Docker Compose + perfiles dinámicos de Hyperledger Explorer
├── scripts/                   # Scripts auxiliares (install-fabric.sh, test-chaincode-abac.sh)
├── docker-compose.ipfs.yml    # Nodo IPFS Kubo (v0.43.2)
├── start.sh                   # Arranque completo y portable del sistema
├── stop.sh                    # Apagado limpio sin afectar otros contenedores
├── .env.example               # Variables locales y clave AES-256 de 32 bytes
└── .gitattributes             # Fuerza fin de línea LF en scripts *.sh
```

---

## Guía Paso a Paso desde Cero (Windows + WSL 2 Ubuntu + Docker Desktop)

1. **Configurar Docker Desktop en Windows:**
   - Instala **Docker Desktop** con backend **WSL 2**.
   - En *Settings → Resources → WSL Integration*, activa la integración para tu distribución **Ubuntu**.
2. **Preparar el entorno Ubuntu dentro de WSL 2:**
   - Abre la terminal de **Ubuntu** y trabaja siempre dentro del sistema de archivos Linux (`~/proyectos`), **nunca** bajo `C:\` (`/mnt/c/`) para evitar lentitud extrema y errores de permisos/CRLF.
   - Instala las herramientas nativas en Ubuntu:
     ```bash
     sudo apt update
     sudo apt install -y git curl jq build-essential nodejs npm
     ```
   - Verifica que los binarios resuelvan bajo `/usr/bin/` (y no `/mnt/c/`):
     ```bash
     which docker node npm git curl jq
     docker ps
     ```
3. **Clonar y arrancar el proyecto con un solo comando:**
   ```bash
   mkdir -p ~/proyectos && cd ~/proyectos
   git clone https://github.com/noashigod/ehr-blockchain-fabric.git ehr-blockchain
   cd ehr-blockchain
   chmod +x start.sh stop.sh
   ./start.sh
   ```
   `start.sh` crea `.env` y `frontend/.env`, descarga Hyperledger Fabric `2.5.16` si falta, levanta `test-network` (`-ca -s couchdb`) en `mychannel`, despliega `ehr_cc`, inicia `ipfs_node`, instala dependencias, enrola `paciente1`/`medico1`/`medico2` en `backend/wallet/`, resuelve dinámicamente el archivo `*_sk` para Explorer y arranca PostgreSQL, Explorer (`8080`), Backend (`3000`) y Frontend (`5173`).
4. **Apagar el proyecto de forma segura:**
   ```bash
   ./stop.sh
   ```
   Detiene únicamente los procesos del proyecto y sus contenedores (`explorer`, `ipfs_node` y `test-network`), preservando cualquier otro contenedor que tengas en Docker.

---

## Guion Breve para la Defensa en Vivo

1. **CU1 — Registro cifrado (`medico1`):**
   - Entra a http://localhost:5173, usa el botón rápido `medico1` (`medico1pw`) e inicia sesión.
   - Sube un PDF para `paciente1` (fecha y tipo de examen). Copia el **CID** y el **txId** mostrados.
   - Demuestra confidencialidad en IPFS consultando el objeto directo desde consola:
     ```bash
     curl -s -X POST "http://localhost:5001/api/v0/cat?arg=<CID>" | head -c 80
     ```
     Se observarán bytes cifrados (sin cabecera `%PDF-` ni texto legible).
2. **CU2 — Control de acceso ABAC y Auditoría:**
   - Cierra sesión e inicia como `medico2` (`medico2pw`). Consulta `paciente1` → aparece la alerta roja **"Acceso Denegado"** sin exponer ningún CID y con `txId` de auditoría.
   - Inicia sesión como `paciente1` (`paciente1pw`). Revisa el evento `DENEGADO` en **Auditoría Inmutable** y pulsa **Otorgar Permiso** para `medico1`.
   - Vuelve a `medico1`, consulta `paciente1` y abre **Visualizar** para ver el PDF descifrado en memoria en el modal.
   - Regresa a `paciente1`, verifica los eventos `PERMITIDO` y pulsa **Revocar Permiso** para `medico1`. Comprueba que `medico1` vuelve a recibir **"Acceso Denegado"**.
3. **Auditoría en Hyperledger Explorer:**
   - Abre http://localhost:8080, inicia sesión con `exploreradmin` / `exploreradminpw` y muestra en vivo los bloques generados, las transacciones en `mychannel` y el chaincode `ehr_cc`.

---

## Solución de Problemas Frecuentes

- **Puerto `3000` u `8080` ocupado en el host:**
  Verifica qué proceso o contenedor usa el puerto (`ss -tulpn | grep -E ':(3000|8080)'`). Si es necesario, cambia `BACKEND_PORT` / `VITE_API_URL` o `EXPLORER_PORT` en tu archivo local `.env` (y `frontend/.env`).
- **`permission denied` en `/var/run/docker.sock`:**
  Agrega tu usuario al grupo `docker` en Ubuntu (`sudo usermod -aG docker $USER`), cierra Ubuntu y ejecuta `wsl --shutdown` desde PowerShell de Windows, luego vuelve a abrir Docker Desktop y Ubuntu.
- **Ejecutables cargados desde `/mnt/c/` (Windows):**
  Asegúrate de anteponer rutas Linux en `~/.bashrc`:
  `export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"`
- **Errores `CRLF` (`\r`) al ejecutar scripts `.sh`:**
  El repositorio incluye `.gitattributes` con `*.sh text eol=lf`. Si clonaste con `core.autocrlf=true` en Windows, clona directamente dentro de Ubuntu o normaliza con `sed -i 's/\r$//' *.sh explorer/*.sh scripts/*.sh`.
