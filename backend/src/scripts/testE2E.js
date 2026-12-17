const crypto = require('crypto');

const API_URL = process.env.API_URL || 'http://localhost:3000/api';
const IPFS_URL = process.env.IPFS_URL || 'http://localhost:5001/api/v0';

function assert(cond, message) {
    if (!cond) {
        throw new Error(`ASSERTION FAILED: ${message}`);
    }
}

function buildSamplePdfBuffer() {
    const content = [
        '%PDF-1.4',
        '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
        '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
        '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
        '4 0 obj << /Length 73 >> stream',
        'BT /F1 14 Tf 72 720 Td (EHR Informe Medico: Hemograma Normal - paciente1) Tj ET',
        'endstream endobj',
        '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
        'xref',
        '0 6',
        '0000000000 65535 f ',
        'trailer << /Size 6 /Root 1 0 R >>',
        'startxref',
        '9',
        '%%EOF',
        '',
    ].join('\n');
    return Buffer.from(content, 'utf8');
}

function sha256(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

async function login(id, password) {
    const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, password }),
    });
    const data = await res.json();
    assert(res.ok && data.token, `Login fallido para ${id}: ${JSON.stringify(data)}`);
    return data;
}

async function main() {
    console.log('=== 1. Verificando /api/health ===');
    const healthRes = await fetch(`${API_URL}/health`);
    const health = await healthRes.json();
    console.log('Health:', health);
    assert(healthRes.ok && health.status === 'ok', 'Backend/IPFS health check falló');

    console.log('\n=== 2. Login de identidades (medico1, medico2, paciente1) ===');
    const m1 = await login('medico1', 'medico1pw');
    const m2 = await login('medico2', 'medico2pw');
    const p1 = await login('paciente1', 'paciente1pw');
    console.log(`Logins OK: medico1(${m1.user.rol}), medico2(${m2.user.rol}), paciente1(${p1.user.rol})`);

    console.log('\n=== 3. Subida de PDF cifrado por medico1 ===');
    const originalPdf = buildSamplePdfBuffer();
    const originalHash = sha256(originalPdf);
    const form = new FormData();
    form.append('archivo', new Blob([originalPdf], { type: 'application/pdf' }), 'hemograma_paciente1.pdf');
    form.append('idPaciente', 'paciente1');
    form.append('fecha', '2026-12-16');
    form.append('tipo', 'Hemograma');

    const uploadRes = await fetch(`${API_URL}/historiales`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${m1.token}` },
        body: form,
    });
    const uploadData = await uploadRes.json();
    console.log('Upload response:', { ok: uploadData.ok, cid: uploadData.cid, txId: uploadData.txId });
    assert(uploadRes.status === 201 && uploadData.cid && uploadData.txId, 'Error al subir historial');
    const cid = uploadData.cid;

    console.log('\n=== 4. Verificando almacenamiento CIFRADO en IPFS ===');
    const ipfsRawRes = await fetch(`${IPFS_URL}/cat?arg=${encodeURIComponent(cid)}`, { method: 'POST' });
    assert(ipfsRawRes.ok, 'No se pudo leer el objeto desde IPFS');
    const ipfsRawBuf = Buffer.from(await ipfsRawRes.arrayBuffer());
    const startsWithPdf = ipfsRawBuf.subarray(0, 5).toString('utf8') === '%PDF-';
    const containsPlainText = ipfsRawBuf.toString('utf8').includes('Hemograma');
    console.log(`Bytes en IPFS: ${ipfsRawBuf.length}B | Empieza con %PDF-: ${startsWithPdf} | Texto legible: ${containsPlainText}`);
    assert(!startsWithPdf && !containsPlainText, 'El archivo en IPFS NO está cifrado!');

    console.log('\n=== 5. Consulta de medico2 SIN permiso -> Acceso Denegado + Auditoría ===');
    const deniedRes = await fetch(`${API_URL}/historiales/paciente1`, {
        headers: { Authorization: `Bearer ${m2.token}` },
    });
    const deniedData = await deniedRes.json();
    console.log('Respuesta medico2:', deniedData);
    assert(deniedRes.status === 403 && deniedData.mensaje === 'Acceso Denegado', 'Se esperaba 403 Acceso Denegado');
    assert(!JSON.stringify(deniedData).includes(cid), 'No debe filtrarse ningún CID al denegar acceso');

    const auditRes1 = await fetch(`${API_URL}/auditoria/paciente1`, {
        headers: { Authorization: `Bearer ${p1.token}` },
    });
    const auditData1 = await auditRes1.json();
    const hasDeniedMedico2 = auditData1.auditoria.some(
        (a) => a.solicitanteId === 'medico2' && a.resultado === 'DENEGADO'
    );
    console.log('Auditoría DENEGADO para medico2 registrada:', hasDeniedMedico2);
    assert(hasDeniedMedico2, 'No se registró el intento DENEGADO de medico2 en auditoría');

    console.log('\n=== 6. paciente1 otorga permiso a medico1 ===');
    const grantRes = await fetch(`${API_URL}/permisos/otorgar`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${p1.token}`,
        },
        body: JSON.stringify({ idMedico: 'medico1' }),
    });
    const grantData = await grantRes.json();
    console.log('Otorgar permiso:', { ok: grantData.ok, txId: grantData.txId, activo: grantData.permiso?.activo });
    assert(grantRes.ok && grantData.permiso?.activo === true, 'Error al otorgar permiso');

    console.log('\n=== 7. medico1 consulta y descarga PDF descifrado íntegro ===');
    const listRes = await fetch(`${API_URL}/historiales/paciente1`, {
        headers: { Authorization: `Bearer ${m1.token}` },
    });
    const listData = await listRes.json();
    assert(listRes.ok && listData.acceso === true, 'medico1 autorizado debe poder consultar');
    assert(listData.historiales.some((h) => h.cid === cid), 'El historial subido debe aparecer en la lista');

    const dlRes = await fetch(`${API_URL}/historiales/paciente1/descargar/${encodeURIComponent(cid)}`, {
        headers: { Authorization: `Bearer ${m1.token}` },
    });
    assert(dlRes.ok && dlRes.headers.get('content-type')?.includes('application/pdf'), 'Descarga PDF falló');
    const downloadedPdf = Buffer.from(await dlRes.arrayBuffer());
    const downloadedHash = sha256(downloadedPdf);
    console.log(`SHA-256 original: ${originalHash}`);
    console.log(`SHA-256 descarga: ${downloadedHash}`);
    assert(originalHash === downloadedHash, 'El PDF descifrado no coincide byte a byte con el original!');

    console.log('\n=== 8. paciente1 revoca permiso a medico1 -> Acceso vuelve a bloquearse ===');
    const revRes = await fetch(`${API_URL}/permisos/revocar`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${p1.token}`,
        },
        body: JSON.stringify({ idMedico: 'medico1' }),
    });
    const revData = await revRes.json();
    console.log('Revocar permiso:', { ok: revData.ok, txId: revData.txId, activo: revData.permiso?.activo });
    assert(revRes.ok && revData.permiso?.activo === false, 'Error al revocar permiso');

    const postRevRes = await fetch(`${API_URL}/historiales/paciente1`, {
        headers: { Authorization: `Bearer ${m1.token}` },
    });
    const postRevData = await postRevRes.json();
    console.log('Consulta tras revocación:', postRevData);
    assert(postRevRes.status === 403 && postRevData.mensaje === 'Acceso Denegado', 'Acceso debe bloquearse tras revocar');

    const postRevDlRes = await fetch(`${API_URL}/historiales/paciente1/descargar/${encodeURIComponent(cid)}`, {
        headers: { Authorization: `Bearer ${m1.token}` },
    });
    assert(postRevDlRes.status === 403, 'Descarga debe bloquearse tras revocar');

    console.log('\nTODAS LAS PRUEBAS E2E DE FASE 2 (BACKEND + IPFS + AES-256 + FABRIC) PASARON.');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
