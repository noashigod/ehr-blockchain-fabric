#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="/usr/local/bin:/usr/bin:/bin:${PATH}"

echo "=== MediChain EHR — Inicio Portable del Sistema ==="

# 1. Verificar binarios nativos de Linux y acceso al daemon de Docker
REQUIRED_BINS=(docker node npm git curl jq)
for bin in "${REQUIRED_BINS[@]}"; do
  BIN_PATH="$(command -v "${bin}" || true)"
  if [ -z "${BIN_PATH}" ]; then
    echo "ERROR: No se encontró '${bin}' en el sistema Linux." >&2
    exit 1
  fi
  if [[ "${BIN_PATH}" == /mnt/c/* ]]; then
    echo "ERROR: '${bin}' apunta a Windows (${BIN_PATH}). Instala la versión nativa en Ubuntu." >&2
    exit 1
  fi
done

if ! docker info >/dev/null 2>&1; then
  echo "ERROR: No hay acceso al daemon de Docker. Verifica Docker Desktop (WSL integration) y el grupo 'docker'." >&2
  exit 1
fi

# 2. Crear archivos .env desde .env.example si no existen
if [ ! -f "${ROOT_DIR}/.env" ]; then
  cp "${ROOT_DIR}/.env.example" "${ROOT_DIR}/.env"
  echo "[+] Creado ${ROOT_DIR}/.env desde .env.example"
fi

if [ ! -f "${ROOT_DIR}/frontend/.env" ] && [ -f "${ROOT_DIR}/frontend/.env.example" ]; then
  cp "${ROOT_DIR}/frontend/.env.example" "${ROOT_DIR}/frontend/.env"
  echo "[+] Creado ${ROOT_DIR}/frontend/.env desde frontend/.env.example"
fi

set -a
# shellcheck disable=SC1091
source "${ROOT_DIR}/.env"
set +a

CHANNEL_NAME="${FABRIC_CHANNEL_NAME:-mychannel}"
CC_NAME="${FABRIC_CHAINCODE_NAME:-ehr_cc}"
BACKEND_PORT="${BACKEND_PORT:-3000}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"
EXPLORER_PORT="${EXPLORER_PORT:-8080}"
IPFS_API_PORT="${IPFS_API_PORT:-5001}"

# 3. Descargar Hyperledger Fabric 2.5 LTS si no está presente
if [ ! -d "${ROOT_DIR}/fabric-samples/test-network" ] || [ ! -x "${ROOT_DIR}/fabric-samples/bin/peer" ]; then
  echo "[*] Descargando Hyperledger Fabric 2.5.16 (samples, binarios e imágenes)..."
  chmod +x "${ROOT_DIR}/scripts/install-fabric.sh"
  (cd "${ROOT_DIR}" && "${ROOT_DIR}/scripts/install-fabric.sh" -f 2.5.16 -c 1.5.17 docker samples binary)
fi

TEST_NET_DIR="${ROOT_DIR}/fabric-samples/test-network"

# 4. Levantar red Fabric (-ca -s couchdb) si no está activa
if ! docker ps --format '{{.Names}}' | grep -qx 'peer0.org1.example.com'; then
  echo "[*] Levantando Hyperledger Fabric test-network en canal '${CHANNEL_NAME}'..."
  (cd "${TEST_NET_DIR}" && ./network.sh up createChannel -c "${CHANNEL_NAME}" -ca -s couchdb)
else
  echo "[=] Red Hyperledger Fabric ya se encuentra activa."
fi

# 5. Desplegar chaincode ehr_cc si aún no está committed
export PATH="${ROOT_DIR}/fabric-samples/bin:${PATH}"
export FABRIC_CFG_PATH="${ROOT_DIR}/fabric-samples/config"
export CORE_PEER_TLS_ENABLED=true
export CORE_PEER_LOCALMSPID="Org1MSP"
export CORE_PEER_TLS_ROOTCERT_FILE="${TEST_NET_DIR}/organizations/peerOrganizations/org1.example.com/peers/peer0.org1.example.com/tls/ca.crt"
export CORE_PEER_MSPCONFIGPATH="${TEST_NET_DIR}/organizations/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp"
export CORE_PEER_ADDRESS="localhost:${PEER0_ORG1_PORT:-7051}"

if ! peer lifecycle chaincode querycommitted --channelID "${CHANNEL_NAME}" --name "${CC_NAME}" >/dev/null 2>&1; then
  if [ ! -d "${ROOT_DIR}/chaincode/node_modules" ]; then
    echo "[*] Instalando dependencias de chaincode/..."
    (cd "${ROOT_DIR}/chaincode" && npm install)
  fi
  echo "[*] Desplegando chaincode '${CC_NAME}' en '${CHANNEL_NAME}'..."
  (cd "${TEST_NET_DIR}" && ./network.sh deployCC -ccn "${CC_NAME}" -ccp "${ROOT_DIR}/chaincode" -ccl javascript -c "${CHANNEL_NAME}")
else
  echo "[=] Chaincode '${CC_NAME}' ya se encuentra desplegado en '${CHANNEL_NAME}'."
fi

# 6. Levantar nodo IPFS (ipfs_node)
echo "[*] Asegurando nodo IPFS (ipfs_node)..."
docker compose -f "${ROOT_DIR}/docker-compose.ipfs.yml" up -d

# 7. Instalar dependencias de backend/ y frontend/ si faltan
if [ ! -d "${ROOT_DIR}/backend/node_modules" ]; then
  echo "[*] Instalando dependencias de backend/..."
  (cd "${ROOT_DIR}/backend" && npm install)
fi

if [ ! -d "${ROOT_DIR}/frontend/node_modules" ]; then
  echo "[*] Instalando dependencias de frontend/..."
  (cd "${ROOT_DIR}/frontend" && npm install)
fi

# 8. Enrolar identidades demo en backend/wallet/ si faltan
WALLET_DIR="${ROOT_DIR}/backend/wallet"
if [ ! -f "${WALLET_DIR}/paciente1.json" ] || [ ! -f "${WALLET_DIR}/medico1.json" ] || [ ! -f "${WALLET_DIR}/medico2.json" ]; then
  echo "[*] Enrolando identidades demo (paciente1, medico1, medico2) en backend/wallet/..."
  (cd "${ROOT_DIR}/backend" && node src/scripts/enrollUsers.js)
else
  echo "[=] Identidades demo ya presentes en backend/wallet/."
fi

# 9. Preparar dinámicamente *_sk y levantar Hyperledger Explorer + PostgreSQL
chmod +x "${ROOT_DIR}/explorer/prepare-explorer.sh"
"${ROOT_DIR}/explorer/prepare-explorer.sh"

echo "[*] Levantando Hyperledger Explorer + PostgreSQL en puerto ${EXPLORER_PORT}..."
docker compose --env-file "${ROOT_DIR}/.env" -f "${ROOT_DIR}/explorer/docker-compose.yml" up -d

# 10. Arrancar Backend y Frontend si no están escuchando
mkdir -p "${ROOT_DIR}/.run" "${ROOT_DIR}/logs"

is_port_listening() {
  local port="$1"
  ss -tln 2>/dev/null | grep -qE ":${port}[[:space:]]"
}

if is_port_listening "${BACKEND_PORT}"; then
  echo "[=] Backend ya está escuchando en el puerto ${BACKEND_PORT}."
else
  echo "[*] Iniciando Backend en puerto ${BACKEND_PORT}..."
  (cd "${ROOT_DIR}/backend" && nohup node src/server.js > "${ROOT_DIR}/logs/backend.log" 2>&1 & echo $! > "${ROOT_DIR}/.run/backend.pid")
  sleep 2
fi

if is_port_listening "${FRONTEND_PORT}"; then
  echo "[=] Frontend ya está escuchando en el puerto ${FRONTEND_PORT}."
else
  echo "[*] Iniciando Frontend Vite en puerto ${FRONTEND_PORT}..."
  (cd "${ROOT_DIR}/frontend" && nohup npm run dev > "${ROOT_DIR}/logs/frontend.log" 2>&1 & echo $! > "${ROOT_DIR}/.run/frontend.pid")
  sleep 2
fi

echo ""
echo "==========================================================================="
echo "  MediChain EHR listo para usar"
echo "==========================================================================="
echo "  Frontend Web:          http://localhost:${FRONTEND_PORT}"
echo "  Backend API Health:    http://localhost:${BACKEND_PORT}/api/health"
echo "  Hyperledger Explorer:  http://localhost:${EXPLORER_PORT}"
echo "  IPFS WebUI / API:      http://localhost:${IPFS_API_PORT}/webui"
echo "---------------------------------------------------------------------------"
echo "  Usuarios Demo (Portal Web):"
echo "    - medico1   / medico1pw    (rol: medico)"
echo "    - medico2   / medico2pw    (rol: medico)"
echo "    - paciente1 / paciente1pw  (rol: paciente)"
echo "  Hyperledger Explorer:"
echo "    - exploreradmin / exploreradminpw"
echo "==========================================================================="
