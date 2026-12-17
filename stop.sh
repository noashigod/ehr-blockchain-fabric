#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="/usr/local/bin:/usr/bin:/bin:${PATH}"

echo "=== MediChain EHR — Apagado Limpio del Proyecto ==="

stop_pid_file() {
  local name="$1"
  local pid_file="$2"
  if [ -f "${pid_file}" ]; then
    local pid
    pid="$(cat "${pid_file}")"
    if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
      echo "[*] Deteniendo ${name} (PID ${pid})..."
      kill "${pid}" 2>/dev/null || true
    fi
    rm -f "${pid_file}"
  fi
}

# 1. Detener procesos de Backend y Frontend iniciados por start.sh
stop_pid_file "Backend" "${ROOT_DIR}/.run/backend.pid"
stop_pid_file "Frontend" "${ROOT_DIR}/.run/frontend.pid"

# Respaldo seguro por ruta exacta del proyecto (no afecta otros procesos Node)
pkill -f "${ROOT_DIR}/backend/src/server.js" 2>/dev/null || true
pkill -f "${ROOT_DIR}/frontend/node_modules/.bin/vite" 2>/dev/null || true

# 2. Detener Hyperledger Explorer + PostgreSQL
if [ -f "${ROOT_DIR}/explorer/docker-compose.yml" ]; then
  echo "[*] Deteniendo Hyperledger Explorer y PostgreSQL..."
  docker compose -f "${ROOT_DIR}/explorer/docker-compose.yml" down
fi

# 3. Detener nodo IPFS
if [ -f "${ROOT_DIR}/docker-compose.ipfs.yml" ]; then
  echo "[*] Deteniendo nodo IPFS (ipfs_node)..."
  docker compose -f "${ROOT_DIR}/docker-compose.ipfs.yml" down
fi

# 4. Detener red Hyperledger Fabric test-network
if [ -d "${ROOT_DIR}/fabric-samples/test-network" ]; then
  echo "[*] Deteniendo Hyperledger Fabric test-network..."
  (cd "${ROOT_DIR}/fabric-samples/test-network" && ./network.sh down)
fi

echo "=== Apagado completado sin afectar contenedores externos. ==="
