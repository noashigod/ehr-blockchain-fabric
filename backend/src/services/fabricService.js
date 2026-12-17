const fs = require('fs');
const crypto = require('crypto');
const grpc = require('@grpc/grpc-js');
const { connect, signers } = require('@hyperledger/fabric-gateway');
const config = require('../config');
const walletService = require('./walletService');

let sharedGrpcClient = null;

function getGrpcClient() {
    if (sharedGrpcClient) {
        return sharedGrpcClient;
    }
    const tlsRootCert = fs.readFileSync(config.fabric.tlsRootCertPath);
    const tlsCredentials = grpc.credentials.createSsl(tlsRootCert);
    sharedGrpcClient = new grpc.Client(config.fabric.peerEndpoint, tlsCredentials, {
        'grpc.ssl_target_name_override': config.fabric.peerHostAlias,
    });
    return sharedGrpcClient;
}

/**
 * Extrae el mensaje legible del chaincode cuando @hyperledger/fabric-gateway falla en endorse/evaluate.
 */
function extractFabricErrorMessage(err) {
    if (Array.isArray(err?.details) && err.details.length > 0 && err.details[0]?.message) {
        return err.details[0].message;
    }
    return err?.message || 'Error desconocido al comunicarse con Hyperledger Fabric.';
}

/**
 * Ejecuta una operación contra el contrato ehr_cc usando el certificado X.509 del usuario en la Wallet.
 */
async function withUserContract(userId, callback) {
    const userIdentity = walletService.getIdentity(userId);
    if (!userIdentity) {
        const err = new Error(`La identidad "${userId}" no existe en la Wallet.`);
        err.statusCode = 401;
        throw err;
    }

    const client = getGrpcClient();
    const identity = {
        mspId: userIdentity.mspId || config.fabric.mspId,
        credentials: Buffer.from(userIdentity.certificate, 'utf8'),
    };
    const privateKey = crypto.createPrivateKey(userIdentity.privateKey);
    const signer = signers.newPrivateKeySigner(privateKey);

    const gateway = connect({
        client,
        identity,
        signer,
        evaluateOptions: () => ({ deadline: Date.now() + 10000 }),
        endorseOptions: () => ({ deadline: Date.now() + 15000 }),
        submitOptions: () => ({ deadline: Date.now() + 15000 }),
        commitStatusOptions: () => ({ deadline: Date.now() + 60000 }),
    });

    try {
        const network = gateway.getNetwork(config.fabric.channelName);
        const contract = network.getContract(config.fabric.chaincodeName);
        return await callback(contract);
    } catch (err) {
        if (err.statusCode) {
            throw err;
        }
        const message = extractFabricErrorMessage(err);
        const mapped = new Error(message);
        mapped.statusCode = message.includes('Acceso Denegado') ? 403 : 400;
        throw mapped;
    } finally {
        gateway.close();
    }
}

function parseJsonSafe(rawText) {
    try {
        return JSON.parse(rawText);
    } catch {
        return rawText;
    }
}

async function submitTransaction(userId, fnName, ...args) {
    return withUserContract(userId, async (contract) => {
        const proposal = contract.newProposal(fnName, {
            arguments: args.map((a) => String(a ?? '')),
        });
        const endorsed = await proposal.endorse();
        const commit = await endorsed.submit();
        const status = await commit.getStatus();
        if (!status.successful) {
            throw new Error(`Transacción "${fnName}" rechazada en commit (código ${status.code}).`);
        }

        const rawPayload = Buffer.from(endorsed.getResult()).toString('utf8');
        return {
            txId: commit.getTransactionId(),
            blockNumber: status.blockNumber ? status.blockNumber.toString() : null,
            result: parseJsonSafe(rawPayload),
        };
    });
}

async function evaluateTransaction(userId, fnName, ...args) {
    return withUserContract(userId, async (contract) => {
        const resultBytes = await contract.evaluateTransaction(
            fnName,
            ...args.map((a) => String(a ?? ''))
        );
        const rawPayload = Buffer.from(resultBytes).toString('utf8');
        return {
            result: parseJsonSafe(rawPayload),
        };
    });
}

module.exports = {
    submitTransaction,
    evaluateTransaction,
};
