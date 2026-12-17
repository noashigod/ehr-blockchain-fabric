const crypto = require('crypto');
const config = require('../config');

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

/**
 * Normaliza la clave AES-256 a exactamente 32 bytes (UTF-8 de 32 chars o hex de 64 chars).
 */
function getAesKeyBuffer() {
    const raw = config.aesSecretKey;
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        return Buffer.from(raw, 'hex');
    }
    const buf = Buffer.from(raw, 'utf8');
    if (buf.length !== 32) {
        throw new Error(`AES_SECRET_KEY debe tener exactamente 32 bytes (actual: ${buf.length} bytes).`);
    }
    return buf;
}

/**
 * Cifra un Buffer en memoria usando AES-256-GCM.
 * Formato resultante: [IV (12B) | AuthTag (16B) | Ciphertext]
 */
function encryptBuffer(plainBuffer) {
    const key = getAesKeyBuffer();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, encrypted]);
}

/**
 * Descifra en memoria un Buffer generado por encryptBuffer().
 */
function decryptBuffer(packedBuffer) {
    if (!Buffer.isBuffer(packedBuffer) || packedBuffer.length <= IV_LENGTH + AUTH_TAG_LENGTH) {
        throw new Error('Datos cifrados inválidos o corruptos.');
    }
    const key = getAesKeyBuffer();
    const iv = packedBuffer.subarray(0, IV_LENGTH);
    const authTag = packedBuffer.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = packedBuffer.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) {
        return false;
    }
    const [salt, keyHex] = storedHash.split(':');
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(keyHex, 'hex');
    if (derived.length !== expected.length) {
        return false;
    }
    return crypto.timingSafeEqual(derived, expected);
}

module.exports = {
    encryptBuffer,
    decryptBuffer,
    hashPassword,
    verifyPassword,
};
