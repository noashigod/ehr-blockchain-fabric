const fs = require('fs');
const FabricCAServices = require('fabric-ca-client');
const config = require('../config');
const walletService = require('../services/walletService');
const { hashPassword } = require('../services/cryptoService');

const DEFAULT_USERS = [
    { id: 'paciente1', password: 'paciente1pw', rol: 'paciente' },
    { id: 'medico1', password: 'medico1pw', rol: 'medico' },
    { id: 'medico2', password: 'medico2pw', rol: 'medico' },
];

async function buildCaClient() {
    const caTlsCert = fs.readFileSync(config.fabric.caTlsCertPath, 'utf8');
    return new FabricCAServices(
        config.fabric.caUrl,
        { trustedRoots: caTlsCert, verify: true },
        config.fabric.caName
    );
}

/**
 * Crea un User context compatible con fabric-ca-client a partir del enrollment del admin CA.
 */
async function getCaAdminUser(caClient) {
    const enrollment = await caClient.enroll({
        enrollmentID: 'admin',
        enrollmentSecret: 'adminpw',
    });

    const { User } = require('fabric-common');
    const cryptoSuite = caClient.getCryptoSuite();
    const adminUser = new User('admin');
    adminUser.setCryptoSuite(cryptoSuite);
    await adminUser.setEnrollment(
        enrollment.key,
        enrollment.certificate,
        config.fabric.mspId
    );
    return adminUser;
}

async function registerAndEnrollUser(caClient, adminUser, { id, password, rol }) {
    try {
        await caClient.register(
            {
                affiliation: 'org1.department1',
                enrollmentID: id,
                enrollmentSecret: password,
                role: 'client',
                maxEnrollments: -1,
                attrs: [{ name: 'rol', value: rol, ecert: true }],
            },
            adminUser
        );
        console.log(`  [+] Usuario "${id}" (rol=${rol}) registrado en ${config.fabric.caName}.`);
    } catch (err) {
        const msg = err?.message || '';
        if (msg.includes('already registered')) {
            console.log(`  [=] Usuario "${id}" ya estaba registrado en ${config.fabric.caName}; procediendo a enrolar.`);
        } else {
            throw err;
        }
    }

    const enrollment = await caClient.enroll({
        enrollmentID: id,
        enrollmentSecret: password,
        attr_reqs: [{ name: 'rol', optional: false }],
    });

    walletService.saveIdentity({
        id,
        rol,
        mspId: config.fabric.mspId,
        passwordHash: hashPassword(password),
        certificate: enrollment.certificate,
        privateKey: enrollment.key.toBytes(),
    });
    console.log(`  [✓] Identidad "${id}" guardada en Wallet (${config.fabric.walletPath}).`);
}

async function main() {
    console.log(`Conectando a Fabric CA (${config.fabric.caUrl})...`);
    const caClient = await buildCaClient();
    const adminUser = await getCaAdminUser(caClient);

    for (const user of DEFAULT_USERS) {
        await registerAndEnrollUser(caClient, adminUser, user);
    }

    console.log('Enrolamiento en Wallet completado correctamente.');
}

if (require.main === module) {
    main().catch((err) => {
        console.error('Error en enrolamiento:', err);
        process.exit(1);
    });
}

module.exports = {
    DEFAULT_USERS,
    registerAndEnrollUser,
    main,
};
