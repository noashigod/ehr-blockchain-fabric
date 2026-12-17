const path = require('path');
const dotenv = require('dotenv');

const ROOT_DIR = path.resolve(__dirname, '../..');
dotenv.config({ path: path.join(ROOT_DIR, '.env') });

const TEST_NET_DIR = path.join(ROOT_DIR, 'fabric-samples', 'test-network');
const ORG1_PEER_TLS_CERT = path.join(
    TEST_NET_DIR,
    'organizations/peerOrganizations/org1.example.com/peers/peer0.org1.example.com/tls/ca.crt'
);
const ORG1_CA_TLS_CERT = path.join(
    TEST_NET_DIR,
    'organizations/fabric-ca/org1/ca-cert.pem'
);

const rawWalletPath = process.env.FABRIC_WALLET_PATH || './backend/wallet';
const walletPath = path.isAbsolute(rawWalletPath)
    ? rawWalletPath
    : path.resolve(ROOT_DIR, rawWalletPath);

module.exports = {
    rootDir: ROOT_DIR,
    port: Number(process.env.BACKEND_PORT || 3000),
    aesSecretKey: process.env.AES_SECRET_KEY || 'EHR_AES_256_DEMO_KEY_32_BYTES_01',
    jwtSecret: process.env.JWT_SECRET || 'ehr_jwt_local_secret_dev_only',
    fabric: {
        channelName: process.env.FABRIC_CHANNEL_NAME || 'mychannel',
        chaincodeName: process.env.FABRIC_CHAINCODE_NAME || 'ehr_cc',
        mspId: process.env.FABRIC_MSP_ID || 'Org1MSP',
        peerEndpoint: process.env.FABRIC_PEER_ENDPOINT || `localhost:${process.env.PEER0_ORG1_PORT || 7051}`,
        peerHostAlias: process.env.FABRIC_PEER_HOST_ALIAS || 'peer0.org1.example.com',
        tlsRootCertPath: ORG1_PEER_TLS_CERT,
        caUrl: process.env.FABRIC_CA_URL || `https://localhost:${process.env.CA_ORG1_PORT || 7054}`,
        caName: process.env.FABRIC_CA_NAME || 'ca-org1',
        caTlsCertPath: ORG1_CA_TLS_CERT,
        walletPath,
    },
    ipfs: {
        apiUrl: `http://${process.env.IPFS_API_HOST || 'localhost'}:${process.env.IPFS_API_PORT || 5001}`,
    },
};
