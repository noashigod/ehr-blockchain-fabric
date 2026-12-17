const fs = require('fs');
const path = require('path');
const config = require('../config');

function ensureWalletDir() {
    fs.mkdirSync(config.fabric.walletPath, { recursive: true });
}

function getIdentityPath(userId) {
    if (!/^[a-zA-Z0-9_-]+$/.test(userId)) {
        throw new Error('Identificador de usuario inválido.');
    }
    return path.join(config.fabric.walletPath, `${userId}.json`);
}

function saveIdentity(identity) {
    ensureWalletDir();
    const filePath = getIdentityPath(identity.id);
    fs.writeFileSync(filePath, JSON.stringify(identity, null, 2), { mode: 0o600 });
}

function getIdentity(userId) {
    const filePath = getIdentityPath(userId);
    if (!fs.existsSync(filePath)) {
        return null;
    }
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function listUsers() {
    ensureWalletDir();
    const files = fs.readdirSync(config.fabric.walletPath).filter((f) => f.endsWith('.json'));
    return files.map((file) => {
        const data = JSON.parse(fs.readFileSync(path.join(config.fabric.walletPath, file), 'utf8'));
        return {
            id: data.id,
            rol: data.rol,
            mspId: data.mspId,
        };
    });
}

module.exports = {
    ensureWalletDir,
    saveIdentity,
    getIdentity,
    listUsers,
};
