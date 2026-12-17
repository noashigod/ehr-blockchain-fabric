const express = require('express');
const multer = require('multer');
const { requireAuth } = require('../middleware/authMiddleware');
const { encryptBuffer, decryptBuffer } = require('../services/cryptoService');
const { uploadEncryptedBuffer, downloadEncryptedBuffer } = require('../services/ipfsService');
const { submitTransaction, evaluateTransaction } = require('../services/fabricService');

const router = express.Router();
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024 },
});

router.use(requireAuth);

/**
 * POST /api/historiales
 * Sube un PDF (solo rol === "medico"), lo cifra con AES-256-GCM en memoria,
 * lo guarda en IPFS y registra su CID + metadatos en Hyperledger Fabric.
 */
router.post('/historiales', upload.single('archivo'), async (req, res, next) => {
    try {
        const { idPaciente, fecha, tipo } = req.body || {};
        if (!req.file) {
            return res.status(400).json({ error: 'Debe adjuntar el archivo PDF en el campo "archivo".' });
        }
        if (!idPaciente || !fecha || !tipo) {
            return res.status(400).json({ error: 'Los campos "idPaciente", "fecha" y "tipo" son obligatorios.' });
        }

        if (req.user.rol !== 'medico') {
            return res.status(403).json({
                error: 'Acceso Denegado: solo un usuario con rol "medico" puede registrar historiales.',
            });
        }

        const encryptedBuffer = encryptBuffer(req.file.buffer);
        const cid = await uploadEncryptedBuffer(
            encryptedBuffer,
            `${req.file.originalname || 'historial'}.enc`
        );

        const { txId, blockNumber, result } = await submitTransaction(
            req.user.id,
            'registrarHistorial',
            idPaciente.trim(),
            req.user.id,
            cid,
            fecha.trim(),
            tipo.trim()
        );

        return res.status(201).json({
            ok: true,
            cid,
            txId,
            blockNumber,
            historial: result,
        });
    } catch (err) {
        return next(err);
    }
});

/**
 * GET /api/historiales/:idPaciente
 * Consulta historiales en el chaincode (generando registro de auditoría en el ledger).
 */
router.get('/historiales/:idPaciente', async (req, res, next) => {
    try {
        const { idPaciente } = req.params;
        const idMedico = req.user.rol === 'medico' ? req.user.id : '';

        const { txId, result } = await submitTransaction(
            req.user.id,
            'consultarHistorial',
            idPaciente,
            idMedico
        );

        if (!result || result.acceso !== true) {
            return res.status(403).json({
                acceso: false,
                mensaje: result?.mensaje || 'Acceso Denegado',
                txId,
                historiales: [],
            });
        }

        return res.json({
            ...result,
            txId,
        });
    } catch (err) {
        return next(err);
    }
});

/**
 * GET /api/historiales/:idPaciente/descargar/:cid
 * Verifica permiso en el chaincode antes de descargar desde IPFS y descifrar el PDF en memoria.
 */
router.get('/historiales/:idPaciente/descargar/:cid', async (req, res, next) => {
    try {
        const { idPaciente, cid } = req.params;
        const idMedico = req.user.rol === 'medico' ? req.user.id : '';

        const { result } = await submitTransaction(
            req.user.id,
            'consultarHistorial',
            idPaciente,
            idMedico
        );

        if (!result || result.acceso !== true) {
            return res.status(403).json({
                acceso: false,
                mensaje: result?.mensaje || 'Acceso Denegado',
            });
        }

        const historiales = Array.isArray(result.historiales) ? result.historiales : [];
        const match = historiales.find((h) => h.cid === cid);
        if (!match) {
            return res.status(404).json({
                error: `El CID "${cid}" no corresponde a un historial del paciente "${idPaciente}".`,
            });
        }

        const encryptedBuffer = await downloadEncryptedBuffer(cid);
        const plainPdfBuffer = decryptBuffer(encryptedBuffer);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${match.idHistorial || cid}.pdf"`);
        return res.send(plainPdfBuffer);
    } catch (err) {
        return next(err);
    }
});

/**
 * POST /api/permisos/otorgar
 */
router.post('/permisos/otorgar', async (req, res, next) => {
    try {
        const { idPaciente, idMedico } = req.body || {};
        const targetPaciente = (idPaciente || req.user.id || '').trim();
        if (!targetPaciente || !idMedico) {
            return res.status(400).json({ error: 'Se requiere "idMedico".' });
        }

        const { txId, result } = await submitTransaction(
            req.user.id,
            'otorgarPermiso',
            targetPaciente,
            idMedico.trim()
        );

        return res.json({ ok: true, txId, permiso: result });
    } catch (err) {
        return next(err);
    }
});

/**
 * POST /api/permisos/revocar
 */
router.post('/permisos/revocar', async (req, res, next) => {
    try {
        const { idPaciente, idMedico } = req.body || {};
        const targetPaciente = (idPaciente || req.user.id || '').trim();
        if (!targetPaciente || !idMedico) {
            return res.status(400).json({ error: 'Se requiere "idMedico".' });
        }

        const { txId, result } = await submitTransaction(
            req.user.id,
            'revocarPermiso',
            targetPaciente,
            idMedico.trim()
        );

        return res.json({ ok: true, txId, permiso: result });
    } catch (err) {
        return next(err);
    }
});

/**
 * GET /api/permisos/:idPaciente
 */
router.get('/permisos/:idPaciente', async (req, res, next) => {
    try {
        const { result } = await evaluateTransaction(
            req.user.id,
            'listarPermisosPaciente',
            req.params.idPaciente
        );
        return res.json({ permisos: result });
    } catch (err) {
        return next(err);
    }
});

/**
 * GET /api/permisos/:idPaciente/:idMedico
 */
router.get('/permisos/:idPaciente/:idMedico', async (req, res, next) => {
    try {
        const { result } = await evaluateTransaction(
            req.user.id,
            'verificarPermiso',
            req.params.idPaciente,
            req.params.idMedico
        );
        return res.json({ permiso: result });
    } catch (err) {
        return next(err);
    }
});

/**
 * GET /api/auditoria/:idPaciente
 */
router.get('/auditoria/:idPaciente', async (req, res, next) => {
    try {
        const { result } = await evaluateTransaction(
            req.user.id,
            'listarAuditoria',
            req.params.idPaciente
        );
        return res.json({ auditoria: result });
    } catch (err) {
        return next(err);
    }
});

module.exports = router;
