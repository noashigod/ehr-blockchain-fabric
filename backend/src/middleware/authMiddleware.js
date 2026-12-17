const jwt = require('jsonwebtoken');
const config = require('../config');

function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    let token = '';

    if (authHeader.startsWith('Bearer ')) {
        token = authHeader.slice(7).trim();
    } else if (typeof req.query?.token === 'string' && req.query.token.trim() !== '') {
        token = req.query.token.trim();
    }

    if (!token) {
        return res.status(401).json({ error: 'Token de autenticación requerido.' });
    }

    try {
        const decoded = jwt.verify(token, config.jwtSecret);
        req.user = {
            id: decoded.id,
            rol: decoded.rol,
            mspId: decoded.mspId,
        };
        return next();
    } catch {
        return res.status(401).json({ error: 'Token inválido o expirado.' });
    }
}

module.exports = {
    requireAuth,
};
