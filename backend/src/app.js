const express = require('express');
const cors = require('cors');
const authRoutes = require('./routes/authRoutes');
const ehrRoutes = require('./routes/ehrRoutes');
const { checkIpfsHealth } = require('./services/ipfsService');

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/health', async (_req, res) => {
    try {
        const ipfs = await checkIpfsHealth();
        return res.json({
            status: 'ok',
            ipfsVersion: ipfs.Version,
        });
    } catch (err) {
        return res.status(503).json({
            status: 'degraded',
            error: err.message,
        });
    }
});

app.use('/api/auth', authRoutes);
app.use('/api', ehrRoutes);

app.use((err, _req, res, _next) => {
    const status = err.statusCode || 500;
    return res.status(status).json({
        error: err.message || 'Error interno del servidor.',
    });
});

module.exports = app;
