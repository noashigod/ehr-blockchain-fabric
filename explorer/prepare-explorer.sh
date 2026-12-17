#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

ORG1_ADMIN_MSP="${ROOT_DIR}/fabric-samples/test-network/organizations/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp"
KEYSTORE_DIR="${ORG1_ADMIN_MSP}/keystore"
SIGNCERTS_DIR="${ORG1_ADMIN_MSP}/signcerts"

if [ ! -d "${KEYSTORE_DIR}" ] || [ ! -d "${SIGNCERTS_DIR}" ]; then
  echo "ERROR: No se encontraron certificados de Admin@org1.example.com en ${ORG1_ADMIN_MSP}" >&2
  exit 1
fi

SK_FILE="$(find "${KEYSTORE_DIR}" -maxdepth 1 -type f -name '*_sk' -print -quit)"
if [ -z "${SK_FILE}" ]; then
  echo "ERROR: No se encontró ningún archivo *_sk en ${KEYSTORE_DIR}" >&2
  exit 1
fi

CERT_FILE="$(find "${SIGNCERTS_DIR}" -maxdepth 1 -type f -name '*.pem' -print -quit)"
if [ -z "${CERT_FILE}" ]; then
  echo "ERROR: No se encontró certificado *.pem en ${SIGNCERTS_DIR}" >&2
  exit 1
fi

SK_BASENAME="$(basename "${SK_FILE}")"
CERT_BASENAME="$(basename "${CERT_FILE}")"

CONTAINER_SK_PATH="/tmp/crypto/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp/keystore/${SK_BASENAME}"
CONTAINER_CERT_PATH="/tmp/crypto/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp/signcerts/${CERT_BASENAME}"

TEMPLATE="${SCRIPT_DIR}/connection-profile/test-network.template.json"
OUTPUT="${SCRIPT_DIR}/connection-profile/test-network.json"

sed -e "s|__ADMIN_PRIVATE_KEY_PATH__|${CONTAINER_SK_PATH}|g" \
    -e "s|__ADMIN_CERT_PATH__|${CONTAINER_CERT_PATH}|g" \
    "${TEMPLATE}" > "${OUTPUT}"

echo "Perfil de Hyperledger Explorer actualizado dinámicamente:"
echo "  - adminPrivateKey: ${CONTAINER_SK_PATH}"
echo "  - signedCert:      ${CONTAINER_CERT_PATH}"
