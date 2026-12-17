const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../config');
const walletService = require('../services/walletService');
const { verifyPassword } = require('../services/cryptoService');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/login', (req, res) => {
    const { id, password } = req.body || {};
    if (!id || !password) {
        return res.status(400).json({ error: 'Se requieren los campos "id" y "password".' });
    }

    const identity = walletService.getIdentity(String(id).trim());
    if (!identity || !verifyPassword(String(password), identity.passwordHash)) {
        return res.status(401).json({ error: 'Credenciales inválidas.' });
    }

    const payload = {
        id: identity.id,
        rol: identity.rol,
        mspId: identity.mspId,
    };

    const token = jwt.sign(payload, config.jwtSecret, { expiresIn: '8h' });
    return res.json({
        token,
        user: payload,
    });
});

router.get('/me', requireAuth, (req, res) => {
    return res.json({ user: req.user });
});

router.get('/users', (_req, res) => {
    return res.json({ users: walletService.listUsers() });
});

module.exports = router;
