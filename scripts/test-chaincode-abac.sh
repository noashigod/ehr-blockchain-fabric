#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_NET_DIR="${ROOT_DIR}/fabric-samples/test-network"

export PATH="${ROOT_DIR}/fabric-samples/bin:/usr/local/bin:/usr/bin:/bin:${PATH}"
export FABRIC_CFG_PATH="${ROOT_DIR}/fabric-samples/config"
export CORE_PEER_TLS_ENABLED=true
export CORE_PEER_LOCALMSPID="Org1MSP"
export CORE_PEER_TLS_ROOTCERT_FILE="${TEST_NET_DIR}/organizations/peerOrganizations/org1.example.com/peers/peer0.org1.example.com/tls/ca.crt"
export CORE_PEER_ADDRESS="localhost:7051"

ORDERER_CA="${TEST_NET_DIR}/organizations/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem"
ORG1_CA_CERT="${TEST_NET_DIR}/organizations/fabric-ca/org1/ca-cert.pem"
ORG1_TLS_CERT="${TEST_NET_DIR}/organizations/peerOrganizations/org1.example.com/peers/peer0.org1.example.com/tls/ca.crt"
ORG2_TLS_CERT="${TEST_NET_DIR}/organizations/peerOrganizations/org2.example.com/peers/peer0.org2.example.com/tls/ca.crt"
ORG1_DIR="${TEST_NET_DIR}/organizations/peerOrganizations/org1.example.com"

CHANNEL_NAME="mychannel"
CC_NAME="ehr_cc"

register_and_enroll() {
  local user_id="$1"
  local user_pw="$2"
  local rol="$3"
  local user_msp="${ORG1_DIR}/users/${user_id}@org1.example.com/msp"

  if [ -d "${user_msp}/signcerts" ]; then
    echo "==> Identidad ${user_id} (rol=${rol}) ya enrolada."
    return 0
  fi

  echo "==> Registrando y enrolando ${user_id} (rol=${rol}) en ca_org1..."
  export FABRIC_CA_CLIENT_HOME="${ORG1_DIR}/"
  fabric-ca-client register \
    --caname ca-org1 \
    --id.name "${user_id}" \
    --id.secret "${user_pw}" \
    --id.type client \
    --id.attrs "rol=${rol}:ecert" \
    --tls.certfiles "${ORG1_CA_CERT}" >/dev/null

  fabric-ca-client enroll \
    -u "https://${user_id}:${user_pw}@localhost:7054" \
    --caname ca-org1 \
    -M "${user_msp}" \
    --enrollment.attrs "rol" \
    --tls.certfiles "${ORG1_CA_CERT}" >/dev/null

  cp "${ORG1_DIR}/msp/config.yaml" "${user_msp}/config.yaml"
}

invoke_as() {
  local user_id="$1"
  local ctor="$2"
  export CORE_PEER_MSPCONFIGPATH="${ORG1_DIR}/users/${user_id}@org1.example.com/msp"
  peer chaincode invoke \
    -o localhost:7050 \
    --ordererTLSHostnameOverride orderer.example.com \
    --tls --cafile "${ORDERER_CA}" \
    -C "${CHANNEL_NAME}" \
    -n "${CC_NAME}" \
    --peerAddresses localhost:7051 --tlsRootCertFiles "${ORG1_TLS_CERT}" \
    --peerAddresses localhost:9051 --tlsRootCertFiles "${ORG2_TLS_CERT}" \
    --waitForEvent \
    -c "${ctor}" 2>&1
}

query_as() {
  local user_id="$1"
  local ctor="$2"
  export CORE_PEER_MSPCONFIGPATH="${ORG1_DIR}/users/${user_id}@org1.example.com/msp"
  peer chaincode query \
    -C "${CHANNEL_NAME}" \
    -n "${CC_NAME}" \
    -c "${ctor}" 2>&1
}

echo "=== 1. Registro y enrolamiento de identidades ABAC en ca_org1 ==="
register_and_enroll "medico1" "medico1pw" "medico"
register_and_enroll "medico2" "medico2pw" "medico"
register_and_enroll "paciente1" "paciente1pw" "paciente"

echo ""
echo "=== 2. Prueba registrarHistorial (medico1 -> OK) ==="
OUT=$(invoke_as "medico1" '{"function":"registrarHistorial","Args":["paciente1","medico1","QmTestCidFase1Lab001","2026-12-16","Laboratorio"]}')
echo "${OUT}"
echo "${OUT}" | grep -q "QmTestCidFase1Lab001"

echo ""
echo "=== 3. Prueba negativa registrarHistorial (paciente1 -> RECHAZADO) ==="
if invoke_as "paciente1" '{"function":"registrarHistorial","Args":["paciente1","paciente1","QmFakeCid","2026-12-16","RayosX"]}'; then
  echo "ERROR: Se esperaba rechazo cuando un paciente intenta registrar historial."
  exit 1
else
  echo "OK: paciente1 rechazado correctamente al intentar registrarHistorial."
fi

echo ""
echo "=== 4. Prueba consultarHistorial SIN permiso (medico2 -> Acceso Denegado + Auditoria) ==="
OUT=$(invoke_as "medico2" '{"function":"consultarHistorial","Args":["paciente1","medico2"]}')
echo "${OUT}"
echo "${OUT}" | grep -q "Acceso Denegado"
if echo "${OUT}" | grep -q "QmTestCidFase1Lab001"; then
  echo "ERROR: Se filtró un CID sin permiso!"
  exit 1
fi

echo ""
echo "=== 5. Prueba negativa otorgarPermiso (medico1 -> RECHAZADO) ==="
if invoke_as "medico1" '{"function":"otorgarPermiso","Args":["paciente1","medico1"]}'; then
  echo "ERROR: Se esperaba rechazo cuando un médico intenta otorgar permiso."
  exit 1
else
  echo "OK: medico1 rechazado correctamente al intentar otorgarPermiso."
fi

echo ""
echo "=== 6. Prueba otorgarPermiso (paciente1 -> medico1) ==="
OUT=$(invoke_as "paciente1" '{"function":"otorgarPermiso","Args":["paciente1","medico1"]}')
echo "${OUT}"
echo "${OUT}" | grep -q 'activo.*true'

echo ""
echo "=== 7. Prueba consultarHistorial CON permiso (medico1 -> Acceso Permitido + CID) ==="
OUT=$(invoke_as "medico1" '{"function":"consultarHistorial","Args":["paciente1","medico1"]}')
echo "${OUT}"
echo "${OUT}" | grep -q "Acceso Permitido"
echo "${OUT}" | grep -q "QmTestCidFase1Lab001"

echo ""
echo "=== 8. Prueba consultarHistorial por propio paciente (paciente1 -> Acceso Permitido + CID) ==="
OUT=$(query_as "paciente1" '{"function":"consultarHistorial","Args":["paciente1",""]}')
echo "${OUT}"
echo "${OUT}" | grep -q "Acceso Permitido"
echo "${OUT}" | grep -q "QmTestCidFase1Lab001"

echo ""
echo "=== 9. Prueba revocarPermiso (paciente1 -> medico1) ==="
OUT=$(invoke_as "paciente1" '{"function":"revocarPermiso","Args":["paciente1","medico1"]}')
echo "${OUT}"
echo "${OUT}" | grep -q 'activo.*false'

echo ""
echo "=== 10. Prueba consultarHistorial TRAS revocacion (medico1 -> Acceso Denegado + Auditoria) ==="
OUT=$(invoke_as "medico1" '{"function":"consultarHistorial","Args":["paciente1","medico1"]}')
echo "${OUT}"
echo "${OUT}" | grep -q "Acceso Denegado"
if echo "${OUT}" | grep -q "QmTestCidFase1Lab001"; then
  echo "ERROR: Se filtró un CID tras revocar el permiso!"
  exit 1
fi

echo ""
echo "=== 11. Consulta auxiliar listarPermisosPaciente y listarAuditoria (paciente1) ==="
PERMISOS=$(query_as "paciente1" '{"function":"listarPermisosPaciente","Args":["paciente1"]}')
echo "Permisos: ${PERMISOS}"
AUDITORIA=$(query_as "paciente1" '{"function":"listarAuditoria","Args":["paciente1"]}')
echo "Auditoria: ${AUDITORIA}"
echo "${AUDITORIA}" | grep -q '"resultado":"DENEGADO"'
echo "${AUDITORIA}" | grep -q '"resultado":"PERMITIDO"'

echo ""
echo "TODAS LAS PRUEBAS ABAC DEL CHAINCODE PASARON CORRECTAMENTE."
