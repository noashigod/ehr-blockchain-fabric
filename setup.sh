#!/usr/bin/env bash
# =============================================================================
# MediChain EHR — Instalador completo de dependencias desde cero (Laboratorio)
# Uso:
#   - Standalone (sin haber clonado aún):
#       curl -fsSL https://raw.githubusercontent.com/noashigod/ehr-blockchain-fabric/main/setup.sh -o setup.sh
#       chmod +x setup.sh && ./setup.sh
#   - Dentro del repositorio ya clonado:
#       chmod +x setup.sh && ./setup.sh
#   - Instalar todo y arrancar el sistema automáticamente al final:
#       ./setup.sh --start
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AUTO_START=false
if [[ "${1:-}" == "--start" ]]; then
  AUTO_START=true
fi

REPO_URL="${REPO_URL:-https://github.com/noashigod/ehr-blockchain-fabric.git}"
TARGET_REPO_DIR="${REPO_DIR:-${HOME}/proyectos/ehr-blockchain}"
NODE_VERSION="22.14.0"
JQ_VERSION="1.7.1"
FABRIC_VERSION="2.5.16"
FABRIC_CA_VERSION="1.5.17"

# Colores (solo si la terminal los soporta)
if [[ -t 1 ]]; then
  C_RESET='\033[0m'
  C_BLUE='\033[1;34m'
  C_GREEN='\033[1;32m'
  C_YELLOW='\033[1;33m'
  C_RED='\033[1;31m'
else
  C_RESET='' C_BLUE='' C_GREEN='' C_YELLOW='' C_RED=''
fi

info() { echo -e "${C_BLUE}[*]${C_RESET} $*"; }
ok()   { echo -e "${C_GREEN}[✓]${C_RESET} $*"; }
warn() { echo -e "${C_YELLOW}[!]${C_RESET} $*"; }
fail() { echo -e "${C_RED}[ERROR]${C_RESET} $*" >&2; }

on_error() {
  local exit_code="$1"
  local line_no="$2"
  local failed_cmd="$3"
  echo "" >&2
  fail "El script falló en la línea ${line_no} (código ${exit_code})."
  fail "Comando fallido: ${failed_cmd}"
  echo "Revisa el mensaje anterior, corrige el problema y vuelve a ejecutar ./setup.sh (es seguro reintentar)." >&2
  exit "${exit_code}"
}
trap 'on_error $? $LINENO "$BASH_COMMAND"' ERR

retry_cmd() {
  local max_attempts="$1"
  local delay_sec="$2"
  shift 2
  local attempt=1
  until "$@"; do
    if (( attempt >= max_attempts )); then
      fail "Se agotaron los ${max_attempts} intentos para: $*"
      return 1
    fi
    warn "Intento ${attempt}/${max_attempts} falló. Reintentando en ${delay_sec}s..."
    sleep "${delay_sec}"
    attempt=$((attempt + 1))
  done
}

echo "==========================================================================="
echo "  MediChain EHR — Setup de Dependencias desde Cero"
echo "==========================================================================="

# ---------------------------------------------------------------------------
# 1. Validar entorno Linux y arquitectura
# ---------------------------------------------------------------------------
OS_NAME="$(uname -s)"
if [[ "${OS_NAME}" != "Linux" ]]; then
  fail "Este script debe ejecutarse en Linux o WSL 2 (Ubuntu), no en '${OS_NAME}'."
  exit 1
fi

ARCH_RAW="$(uname -m)"
case "${ARCH_RAW}" in
  x86_64|amd64) NODE_ARCH="x64"; JQ_ARCH="amd64" ;;
  aarch64|arm64) NODE_ARCH="arm64"; JQ_ARCH="arm64" ;;
  *)
    fail "Arquitectura no soportada: ${ARCH_RAW} (se esperaba x86_64 o aarch64)."
    exit 1
    ;;
esac
ok "Sistema Linux (${ARCH_RAW}) detectado."

# ---------------------------------------------------------------------------
# 2. Detectar privilegios sudo y preparar PATH local
# ---------------------------------------------------------------------------
export PATH="${HOME}/.local/bin:/usr/local/bin:/usr/bin:/bin:${PATH}"
mkdir -p "${HOME}/.local/bin"

HAS_SUDO=false
if [[ "${EUID}" -eq 0 ]]; then
  HAS_SUDO=true
elif command -v sudo >/dev/null 2>&1; then
  if sudo -n true >/dev/null 2>&1; then
    HAS_SUDO=true
  elif [[ -t 0 ]]; then
    info "Se solicitará contraseña de sudo (si hace falta instalar paquetes base)..."
    if sudo -v; then
      HAS_SUDO=true
    fi
  fi
fi

run_privileged() {
  if [[ "${EUID}" -eq 0 ]]; then
    "$@"
  elif [[ "${HAS_SUDO}" == "true" ]]; then
    sudo "$@"
  else
    return 1
  fi
}

# ---------------------------------------------------------------------------
# 3. Instalar herramientas base del sistema (git, curl, tar, xz, build tools)
# ---------------------------------------------------------------------------
APT_PACKAGES=()
command -v git >/dev/null 2>&1       || APT_PACKAGES+=(git)
command -v curl >/dev/null 2>&1      || APT_PACKAGES+=(curl)
command -v tar >/dev/null 2>&1       || APT_PACKAGES+=(tar)
command -v xz >/dev/null 2>&1        || APT_PACKAGES+=(xz-utils)
command -v gcc >/dev/null 2>&1       || APT_PACKAGES+=(build-essential)
command -v g++ >/dev/null 2>&1       || APT_PACKAGES+=(build-essential)
command -v python3 >/dev/null 2>&1   || APT_PACKAGES+=(python3)
command -v ss >/dev/null 2>&1        || APT_PACKAGES+=(iproute2)

if (( ${#APT_PACKAGES[@]} > 0 )); then
  UNIQUE_PKGS=($(printf "%s\n" "${APT_PACKAGES[@]}" | sort -u))
  if command -v apt-get >/dev/null 2>&1 && [[ "${HAS_SUDO}" == "true" ]]; then
    info "Instalando paquetes base del sistema: ${UNIQUE_PKGS[*]}..."
    retry_cmd 3 3 run_privileged apt-get update -qq
    retry_cmd 3 3 run_privileged apt-get install -y -qq "${UNIQUE_PKGS[@]}" ca-certificates
    ok "Paquetes base instalados."
  else
    warn "Faltan paquetes (${UNIQUE_PKGS[*]}) y no hay acceso sudo/apt-get; verificando binarios críticos..."
    for req in git curl tar xz; do
      if ! command -v "${req}" >/dev/null 2>&1; then
        fail "Falta '${req}'. Pide al administrador instalar: apt install -y ${UNIQUE_PKGS[*]}"
        exit 1
      fi
    done
  fi
else
  ok "Herramientas base del sistema ya disponibles (git, curl, tar, xz, gcc, python3, ss)."
fi

# ---------------------------------------------------------------------------
# 4. Localizar o clonar el repositorio si aún no está clonado
# ---------------------------------------------------------------------------
is_ehr_repo() {
  local dir="$1"
  [[ -f "${dir}/start.sh" && -f "${dir}/chaincode/package.json" && -f "${dir}/backend/package.json" ]]
}

if is_ehr_repo "${SCRIPT_DIR}"; then
  ROOT_DIR="${SCRIPT_DIR}"
  ok "Repositorio detectado en: ${ROOT_DIR}"
elif is_ehr_repo "${PWD}"; then
  ROOT_DIR="${PWD}"
  ok "Repositorio detectado en: ${ROOT_DIR}"
elif is_ehr_repo "${TARGET_REPO_DIR}"; then
  ROOT_DIR="${TARGET_REPO_DIR}"
  ok "Repositorio ya estaba clonado en: ${ROOT_DIR}"
else
  if [[ -e "${TARGET_REPO_DIR}" ]] && [[ ! -d "${TARGET_REPO_DIR}/.git" ]]; then
    fail "La ruta '${TARGET_REPO_DIR}' ya existe y no es un repositorio Git válido."
    echo "Elimínala o define otra carpeta con REPO_DIR=~/otra_ruta ./setup.sh" >&2
    exit 1
  fi
  info "Repositorio no encontrado localmente. Clonando desde ${REPO_URL} en ${TARGET_REPO_DIR}..."
  mkdir -p "$(dirname "${TARGET_REPO_DIR}")"
  retry_cmd 3 4 git clone "${REPO_URL}" "${TARGET_REPO_DIR}"
  ROOT_DIR="${TARGET_REPO_DIR}"
  ok "Repositorio clonado correctamente en: ${ROOT_DIR}"
fi

if [[ "${ROOT_DIR}" == /mnt/* ]] && [[ "${ALLOW_MNTC:-0}" != "1" ]]; then
  fail "El repositorio está dentro de una unidad Windows (${ROOT_DIR})."
  echo "En WSL 2 debes trabajar dentro del sistema de archivos Linux (ej. ~/proyectos):" >&2
  echo "  REPO_DIR=~/proyectos/ehr-blockchain ./setup.sh" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# 5. Instalar jq nativo en Linux (si falta o apunta a /mnt/c)
# ---------------------------------------------------------------------------
JQ_BIN="$(command -v jq || true)"
if [[ -z "${JQ_BIN}" || "${JQ_BIN}" == /mnt/* ]]; then
  info "Instalando jq v${JQ_VERSION} (${JQ_ARCH})..."
  TMP_JQ="/tmp/jq-${JQ_ARCH}"
  retry_cmd 3 3 curl -fsSL "https://github.com/jqlang/jq/releases/download/jq-${JQ_VERSION}/jq-linux-${JQ_ARCH}" -o "${TMP_JQ}"
  chmod +x "${TMP_JQ}"
  if [[ "${HAS_SUDO}" == "true" ]]; then
    run_privileged mv "${TMP_JQ}" /usr/local/bin/jq
  else
    mv "${TMP_JQ}" "${HOME}/.local/bin/jq"
  fi
fi
ok "jq listo: $(command -v jq) ($(jq --version))"

# ---------------------------------------------------------------------------
# 6. Instalar Node.js v22 LTS nativo (si falta, apunta a /mnt/c o es < 18)
# ---------------------------------------------------------------------------
need_node_install=false
NODE_BIN="$(command -v node || true)"
NPM_BIN="$(command -v npm || true)"

if [[ -z "${NODE_BIN}" || -z "${NPM_BIN}" || "${NODE_BIN}" == /mnt/* || "${NPM_BIN}" == /mnt/* ]]; then
  need_node_install=true
else
  NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
  if (( NODE_MAJOR < 18 )); then
    warn "Node.js actual ($(node -v)) es menor a v18. Se instalará Node.js v${NODE_VERSION}."
    need_node_install=true
  fi
fi

if [[ "${need_node_install}" == "true" ]]; then
  info "Descargando Node.js v${NODE_VERSION} (linux-${NODE_ARCH})..."
  NODE_TAR="/tmp/node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"
  retry_cmd 3 4 curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz" -o "${NODE_TAR}"

  if [[ "${HAS_SUDO}" == "true" ]]; then
    run_privileged mkdir -p /usr/local/lib/nodejs
    run_privileged tar -xJf "${NODE_TAR}" -C /usr/local/lib/nodejs
    NODE_HOME="/usr/local/lib/nodejs/node-v${NODE_VERSION}-linux-${NODE_ARCH}"
    run_privileged ln -sf "${NODE_HOME}/bin/node" /usr/local/bin/node
    run_privileged ln -sf "${NODE_HOME}/bin/npm" /usr/local/bin/npm
    run_privileged ln -sf "${NODE_HOME}/bin/npx" /usr/local/bin/npx
  else
    mkdir -p "${HOME}/.local/node"
    tar -xJf "${NODE_TAR}" -C "${HOME}/.local/node" --strip-components=1
    ln -sf "${HOME}/.local/node/bin/node" "${HOME}/.local/bin/node"
    ln -sf "${HOME}/.local/node/bin/npm" "${HOME}/.local/bin/npm"
    ln -sf "${HOME}/.local/node/bin/npx" "${HOME}/.local/bin/npx"
    if [[ -f "${HOME}/.bashrc" ]] && ! grep -q '\.local/bin' "${HOME}/.bashrc"; then
      echo 'export PATH="$HOME/.local/bin:$PATH"' >> "${HOME}/.bashrc"
    fi
  fi
  rm -f "${NODE_TAR}"
fi
ok "Node.js listo: $(command -v node) ($(node -v)) | npm $(npm -v)"

# ---------------------------------------------------------------------------
# 7. Verificar Docker y Docker Compose (daemon activo y permisos)
# ---------------------------------------------------------------------------
DOCKER_BIN="$(command -v docker || true)"
if [[ -z "${DOCKER_BIN}" || "${DOCKER_BIN}" == /mnt/* ]]; then
  fail "Docker no está disponible de forma nativa en Linux (${DOCKER_BIN:-no encontrado})."
  echo "Si estás en Windows + WSL 2:" >&2
  echo "  1. Abre Docker Desktop en Windows." >&2
  echo "  2. Ve a Settings -> Resources -> WSL Integration y activa tu distro Ubuntu." >&2
  echo "  3. Reinicia esta terminal y vuelve a ejecutar ./setup.sh." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  DOCKER_ERR="$(docker info 2>&1 || true)"
  if echo "${DOCKER_ERR}" | grep -qi "permission denied"; then
    fail "Sin permisos para acceder al socket de Docker (/var/run/docker.sock)."
    echo "Ejecuta: sudo usermod -aG docker \$USER && newgrp docker" >&2
  else
    fail "El daemon de Docker no responde."
    echo "Asegúrate de que Docker Desktop (o el servicio dockerd) esté iniciado y vuelve a intentar." >&2
    echo "Detalle: ${DOCKER_ERR}" >&2
  fi
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  fail "No se encontró el plugin 'docker compose' (v2)."
  exit 1
fi
ok "Docker listo: $(docker --version) | $(docker compose version)"

# ---------------------------------------------------------------------------
# 8. Verificar puertos libres (advertir si algún servicio ajeno los ocupa)
# ---------------------------------------------------------------------------
REQUIRED_PORTS=(3000 5173 8080 5001 4001 7050 7051 9051 7054 8054 9054 5984 7984)
CONFLICT_PORTS=()
for port in "${REQUIRED_PORTS[@]}"; do
  if ss -tln 2>/dev/null | grep -qE ":${port}[[:space:]]"; then
    CONFLICT_PORTS+=("${port}")
  fi
done
if (( ${#CONFLICT_PORTS[@]} > 0 )); then
  warn "Puertos actualmente en uso: ${CONFLICT_PORTS[*]}. Si pertenecen a una ejecución previa, puedes limpiar con ./stop.sh."
else
  ok "Todos los puertos del sistema (${REQUIRED_PORTS[*]}) están libres."
fi

# ---------------------------------------------------------------------------
# 9. Normalizar saltos de línea LF, permisos y archivos .env
# ---------------------------------------------------------------------------
info "Normalizando permisos y finales de línea LF en scripts..."
shopt -s nullglob
SH_FILES=("${ROOT_DIR}"/*.sh "${ROOT_DIR}"/scripts/*.sh "${ROOT_DIR}"/explorer/*.sh)
for f in "${SH_FILES[@]}"; do
  sed -i 's/\r$//' "${f}"
  chmod +x "${f}"
done
shopt -u nullglob

if [[ ! -f "${ROOT_DIR}/.env" ]] && [[ -f "${ROOT_DIR}/.env.example" ]]; then
  cp "${ROOT_DIR}/.env.example" "${ROOT_DIR}/.env"
  ok "Creado .env desde .env.example"
fi

if [[ ! -f "${ROOT_DIR}/frontend/.env" ]] && [[ -f "${ROOT_DIR}/frontend/.env.example" ]]; then
  cp "${ROOT_DIR}/frontend/.env.example" "${ROOT_DIR}/frontend/.env"
  ok "Creado frontend/.env desde frontend/.env.example"
fi

# ---------------------------------------------------------------------------
# 10. Descargar Hyperledger Fabric 2.5.16 (samples, binarios e imágenes)
# ---------------------------------------------------------------------------
if [[ ! -d "${ROOT_DIR}/fabric-samples/test-network" ]] || [[ ! -x "${ROOT_DIR}/fabric-samples/bin/peer" ]] || [[ ! -x "${ROOT_DIR}/fabric-samples/bin/fabric-ca-client" ]]; then
  info "Descargando Hyperledger Fabric v${FABRIC_VERSION} + CA v${FABRIC_CA_VERSION} (binarios, samples e imágenes Docker)..."
  retry_cmd 3 5 bash -c "cd '${ROOT_DIR}' && '${ROOT_DIR}/scripts/install-fabric.sh' -f '${FABRIC_VERSION}' -c '${FABRIC_CA_VERSION}' docker samples binary"
else
  ok "Hyperledger Fabric v${FABRIC_VERSION} (samples y binarios) ya descargado."
fi

if [[ ! -x "${ROOT_DIR}/fabric-samples/bin/peer" ]] || [[ ! -x "${ROOT_DIR}/fabric-samples/bin/fabric-ca-client" ]]; then
  fail "Faltan binarios 'peer' o 'fabric-ca-client' en ${ROOT_DIR}/fabric-samples/bin."
  exit 1
fi
ok "Binarios Fabric verificados en fabric-samples/bin/"

# ---------------------------------------------------------------------------
# 11. Pre-descargar imágenes Docker de IPFS, CouchDB y Hyperledger Explorer
# ---------------------------------------------------------------------------
EXTRA_IMAGES=(
  "ipfs/kubo:v0.43.2"
  "hyperledger/explorer:latest"
  "hyperledger/explorer-db:latest"
)
for img in "${EXTRA_IMAGES[@]}"; do
  if docker image inspect "${img}" >/dev/null 2>&1; then
    ok "Imagen Docker ya en caché: ${img}"
  else
    info "Descargando imagen Docker ${img}..."
    retry_cmd 3 5 docker pull "${img}"
    ok "Imagen descargada: ${img}"
  fi
done

COUCH_COMPOSE="${ROOT_DIR}/fabric-samples/test-network/compose/compose-couch.yaml"
if [[ -f "${COUCH_COMPOSE}" ]]; then
  COUCH_IMG="$(grep -E '^\s*image:\s*couchdb' "${COUCH_COMPOSE}" | head -n1 | awk '{print $2}' | tr -d '"' || true)"
  if [[ -n "${COUCH_IMG}" ]]; then
    if ! docker image inspect "${COUCH_IMG}" >/dev/null 2>&1; then
      info "Descargando imagen CouchDB (${COUCH_IMG})..."
      retry_cmd 3 5 docker pull "${COUCH_IMG}"
    fi
    ok "Imagen CouchDB lista: ${COUCH_IMG}"
  fi
fi

# ---------------------------------------------------------------------------
# 12. Instalar dependencias npm de chaincode/, backend/ y frontend/
# ---------------------------------------------------------------------------
install_node_module() {
  local dir_name="$1"
  local target_dir="${ROOT_DIR}/${dir_name}"
  if [[ ! -f "${target_dir}/package.json" ]]; then
    fail "No existe ${target_dir}/package.json"
    return 1
  fi
  info "Instalando dependencias npm en ${dir_name}/..."
  if [[ -f "${target_dir}/package-lock.json" ]]; then
    retry_cmd 2 4 bash -c "cd '${target_dir}' && npm ci --no-audit --no-fund || npm install --no-audit --no-fund"
  else
    retry_cmd 2 4 bash -c "cd '${target_dir}' && npm install --no-audit --no-fund"
  fi
  ok "Dependencias instaladas en ${dir_name}/"
}

install_node_module "chaincode"
install_node_module "backend"
install_node_module "frontend"

info "Verificando sintaxis de chaincode/backend y compilación de frontend..."
node --check "${ROOT_DIR}/chaincode/lib/ehrContract.js"
node --check "${ROOT_DIR}/backend/src/server.js"
(cd "${ROOT_DIR}/frontend" && npm run build >/dev/null)
ok "Sintaxis Node.js y build de Vite verificados correctamente."

echo ""
echo "==========================================================================="
echo "  Setup completado con éxito — Todo está listo para arrancar"
echo "==========================================================================="
echo "  Repositorio:  ${ROOT_DIR}"
echo "  Node.js:      $(node -v) ($(command -v node))"
echo "  Docker:       $(docker --version)"
echo "  Fabric bins:  ${ROOT_DIR}/fabric-samples/bin"
echo "---------------------------------------------------------------------------"
echo "  Siguiente paso para iniciar todo el proyecto:"
echo "    cd \"${ROOT_DIR}\" && ./start.sh"
echo "==========================================================================="

if [[ "${AUTO_START}" == "true" ]]; then
  info "Ejecutando ${ROOT_DIR}/start.sh automáticamente..."
  cd "${ROOT_DIR}"
  exec "${ROOT_DIR}/start.sh"
fi
