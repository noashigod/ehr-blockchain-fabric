const config = require('../config');

/**
 * Sube un Buffer cifrado al nodo local de IPFS (Kubo HTTP RPC) y retorna su CID.
 */
async function uploadEncryptedBuffer(buffer, filename = 'historial.enc') {
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: 'application/octet-stream' }), filename);

    const response = await fetch(`${config.ipfs.apiUrl}/api/v0/add?pin=true`, {
        method: 'POST',
        body: form,
    });

    if (!response.ok) {
        const text = await response.text();
        throw new Error(`Error al subir archivo a IPFS (${response.status}): ${text}`);
    }

    const data = await response.json();
    if (!data.Hash) {
        throw new Error('IPFS no devolvió un CID válido.');
    }
    return data.Hash;
}

/**
 * Descarga un archivo cifrado desde IPFS dado su CID y retorna un Buffer.
 */
async function downloadEncryptedBuffer(cid) {
    const response = await fetch(
        `${config.ipfs.apiUrl}/api/v0/cat?arg=${encodeURIComponent(cid)}`,
        { method: 'POST' }
    );

    if (!response.ok) {
        const text = await response.text();
        throw new Error(`Error al descargar CID "${cid}" desde IPFS (${response.status}): ${text}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
}

/**
 * Verifica que el nodo IPFS esté accesible.
 */
async function checkIpfsHealth() {
    const response = await fetch(`${config.ipfs.apiUrl}/api/v0/version`, { method: 'POST' });
    if (!response.ok) {
        throw new Error(`IPFS no responde (${response.status})`);
    }
    return response.json();
}

module.exports = {
    uploadEncryptedBuffer,
    downloadEncryptedBuffer,
    checkIpfsHealth,
};
