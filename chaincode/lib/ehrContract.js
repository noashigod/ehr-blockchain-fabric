'use strict';

const { Contract } = require('fabric-contract-api');

/**
 * Contrato inteligente ABAC para la gestión de Historiales Médicos Electrónicos (EHR).
 * Lee el atributo X.509 `rol` ("medico" | "paciente") del certificado del invocador.
 */
class EhrContract extends Contract {
    constructor() {
        super('EhrContract');
    }

    /**
     * Obtiene un timestamp determinístico en formato ISO-8601 a partir de la transacción.
     */
    _getTxTimestampISO(ctx) {
        const ts = ctx.stub.getTxTimestamp();
        const seconds = Number(ts.seconds.toString());
        const millis = Math.floor(ts.nanos / 1e6);
        return new Date(seconds * 1000 + millis).toISOString();
    }

    /**
     * Extrae el atributo X.509 `rol` del certificado del cliente.
     */
    _getCallerRole(ctx) {
        const rol = ctx.clientIdentity.getAttributeValue('rol');
        if (!rol) {
            throw new Error('Acceso Denegado: el certificado X.509 no contiene el atributo "rol".');
        }
        return rol;
    }

    /**
     * Extrae el identificador del invocador desde atributo `idUsuario`/`uid` o desde el CN del X.509.
     */
    _getCallerId(ctx) {
        const attrId =
            ctx.clientIdentity.getAttributeValue('idUsuario') ||
            ctx.clientIdentity.getAttributeValue('uid');
        if (attrId) {
            return attrId;
        }

        const fullId = ctx.clientIdentity.getID();
        const parts = fullId.split('::');
        const subject = parts[1] || fullId;
        const match = subject.match(/(?:^|\/)CN=([^/]+)/);
        if (!match || !match[1]) {
            throw new Error('No se pudo determinar el identificador CN del certificado X.509.');
        }
        return match[1];
    }

    /**
     * Valida que los argumentos de texto obligatorios no estén vacíos.
     */
    _assertNonEmpty(fields) {
        for (const [name, value] of Object.entries(fields)) {
            if (typeof value !== 'string' || value.trim() === '') {
                throw new Error(`El campo "${name}" es obligatorio y no puede estar vacío.`);
            }
        }
    }

    /**
     * Verifica que el invocador sea el propio paciente.
     */
    _assertPatientSelf(ctx, idPaciente, accion) {
        const rol = this._getCallerRole(ctx);
        const callerId = this._getCallerId(ctx);
        if (rol !== 'paciente') {
            throw new Error(`Acceso Denegado: solo un usuario con rol "paciente" puede ${accion}.`);
        }
        if (callerId !== idPaciente) {
            throw new Error(`Acceso Denegado: el paciente "${callerId}" solo puede ${accion} sobre su propio ID.`);
        }
        return callerId;
    }

    /**
     * Registra un intento fallido en auditoría y devuelve respuesta de acceso denegado sin CID.
     */
    async _denyWithAudit(ctx, auditParams) {
        await this._registrarAuditoria(ctx, {
            ...auditParams,
            accion: 'CONSULTAR_HISTORIAL',
            resultado: 'DENEGADO',
        });
        return JSON.stringify({
            acceso: false,
            mensaje: 'Acceso Denegado',
            historiales: [],
        });
    }

    /**
     * Lee todos los registros almacenados bajo una clave compuesta parcial.
     */
    async _getRecordsByPartialKey(ctx, objectType, attributes) {
        const iterator = await ctx.stub.getStateByPartialCompositeKey(objectType, attributes);
        const records = [];
        try {
            let res = await iterator.next();
            while (!res.done) {
                if (res.value && res.value.value) {
                    records.push(JSON.parse(res.value.value.toString('utf8')));
                }
                res = await iterator.next();
            }
        } finally {
            await iterator.close();
        }
        return records;
    }

    /**
     * Registra un evento de auditoría en el ledger (World State + evento Fabric).
     */
    async _registrarAuditoria(ctx, { idPaciente, idMedico, solicitanteId, solicitanteRol, accion, resultado, motivo }) {
        const txId = ctx.stub.getTxID();
        const timestamp = this._getTxTimestampISO(ctx);
        const auditKey = ctx.stub.createCompositeKey('AUDITORIA', [idPaciente, timestamp, txId]);

        const registro = {
            docType: 'auditoria',
            idPaciente,
            idMedico: idMedico || '',
            solicitanteId,
            solicitanteRol,
            accion,
            resultado,
            motivo,
            txId,
            timestamp,
        };

        await ctx.stub.putState(auditKey, Buffer.from(JSON.stringify(registro)));
        ctx.stub.setEvent(
            resultado === 'DENEGADO' ? 'AccesoDenegado' : 'AccesoPermitido',
            Buffer.from(JSON.stringify(registro))
        );
        return registro;
    }

    /**
     * Registra un nuevo historial médico en el ledger.
     * Solo permitido para usuarios con atributo X.509 rol === "medico".
     */
    async registrarHistorial(ctx, idPaciente, idMedico, cid, fecha, tipo) {
        this._assertNonEmpty({ idPaciente, idMedico, cid, fecha, tipo });

        const rol = this._getCallerRole(ctx);
        const callerId = this._getCallerId(ctx);

        if (rol !== 'medico') {
            throw new Error('Acceso Denegado: solo un usuario con rol "medico" puede registrar historiales.');
        }
        if (callerId !== idMedico) {
            throw new Error(`Acceso Denegado: el certificado "${callerId}" no coincide con idMedico "${idMedico}".`);
        }

        const txId = ctx.stub.getTxID();
        const timestamp = this._getTxTimestampISO(ctx);
        const idHistorial = `HIST-${txId.slice(0, 12)}`;
        const key = ctx.stub.createCompositeKey('HISTORIAL', [idPaciente, idHistorial]);

        const historial = {
            docType: 'historial',
            idHistorial,
            idPaciente,
            idMedico,
            cid,
            fecha,
            tipo,
            registradoPor: callerId,
            txId,
            timestamp,
        };

        await ctx.stub.putState(key, Buffer.from(JSON.stringify(historial)));
        ctx.stub.setEvent('HistorialRegistrado', Buffer.from(JSON.stringify(historial)));

        return JSON.stringify(historial);
    }

    /**
     * Otorga permiso de lectura de historiales a un médico.
     * Solo permitido para el propio paciente (rol === "paciente" y callerId === idPaciente).
     */
    async otorgarPermiso(ctx, idPaciente, idMedico) {
        this._assertNonEmpty({ idPaciente, idMedico });
        const callerId = this._assertPatientSelf(ctx, idPaciente, 'otorgar permisos');

        const key = ctx.stub.createCompositeKey('PERMISO', [idPaciente, idMedico]);
        const timestamp = this._getTxTimestampISO(ctx);
        const txId = ctx.stub.getTxID();

        const permiso = {
            docType: 'permiso',
            idPaciente,
            idMedico,
            activo: true,
            otorgadoEn: timestamp,
            revocadoEn: null,
            actualizadoPor: callerId,
            txId,
        };

        await ctx.stub.putState(key, Buffer.from(JSON.stringify(permiso)));
        ctx.stub.setEvent('PermisoOtorgado', Buffer.from(JSON.stringify(permiso)));

        return JSON.stringify(permiso);
    }

    /**
     * Revoca el permiso de lectura previamente otorgado a un médico.
     * Solo permitido para el propio paciente (rol === "paciente" y callerId === idPaciente).
     */
    async revocarPermiso(ctx, idPaciente, idMedico) {
        this._assertNonEmpty({ idPaciente, idMedico });
        const callerId = this._assertPatientSelf(ctx, idPaciente, 'revocar permisos');

        const key = ctx.stub.createCompositeKey('PERMISO', [idPaciente, idMedico]);
        const existingBytes = await ctx.stub.getState(key);

        let otorgadoEn = null;
        if (existingBytes && existingBytes.length > 0) {
            const existing = JSON.parse(existingBytes.toString('utf8'));
            otorgadoEn = existing.otorgadoEn || null;
        }

        const timestamp = this._getTxTimestampISO(ctx);
        const txId = ctx.stub.getTxID();

        const permiso = {
            docType: 'permiso',
            idPaciente,
            idMedico,
            activo: false,
            otorgadoEn,
            revocadoEn: timestamp,
            actualizadoPor: callerId,
            txId,
        };

        await ctx.stub.putState(key, Buffer.from(JSON.stringify(permiso)));
        ctx.stub.setEvent('PermisoRevocado', Buffer.from(JSON.stringify(permiso)));

        return JSON.stringify(permiso);
    }

    /**
     * Consulta los historiales médicos de un paciente.
     * - Si rol === "paciente": permitido solo si callerId === idPaciente.
     * - Si rol === "medico": permitido solo si callerId === idMedico y existe permiso activo.
     *   Si el médico NO tiene permiso activo, registra el intento en auditoría, emite evento
     *   y retorna "Acceso Denegado" sin entregar ningún CID.
     */
    async consultarHistorial(ctx, idPaciente, idMedico) {
        this._assertNonEmpty({ idPaciente });

        const rol = this._getCallerRole(ctx);
        const callerId = this._getCallerId(ctx);

        if (rol === 'paciente') {
            if (callerId !== idPaciente) {
                return this._denyWithAudit(ctx, {
                    idPaciente,
                    idMedico: idMedico || '',
                    solicitanteId: callerId,
                    solicitanteRol: rol,
                    motivo: 'Un paciente no puede consultar historiales de otro paciente.',
                });
            }
        } else if (rol === 'medico') {
            const medicoConsulta = idMedico || callerId;
            if (callerId !== medicoConsulta) {
                return this._denyWithAudit(ctx, {
                    idPaciente,
                    idMedico: medicoConsulta,
                    solicitanteId: callerId,
                    solicitanteRol: rol,
                    motivo: `El certificado "${callerId}" no coincide con idMedico "${medicoConsulta}".`,
                });
            }

            const permKey = ctx.stub.createCompositeKey('PERMISO', [idPaciente, medicoConsulta]);
            const permBytes = await ctx.stub.getState(permKey);
            const tienePermiso =
                permBytes &&
                permBytes.length > 0 &&
                JSON.parse(permBytes.toString('utf8')).activo === true;

            if (!tienePermiso) {
                return this._denyWithAudit(ctx, {
                    idPaciente,
                    idMedico: medicoConsulta,
                    solicitanteId: callerId,
                    solicitanteRol: rol,
                    motivo: `El médico "${medicoConsulta}" no tiene permiso activo del paciente "${idPaciente}".`,
                });
            }
        } else {
            return this._denyWithAudit(ctx, {
                idPaciente,
                idMedico: idMedico || '',
                solicitanteId: callerId,
                solicitanteRol: rol,
                motivo: `Rol "${rol}" no autorizado para consultar historiales.`,
            });
        }

        const historiales = await this._getRecordsByPartialKey(ctx, 'HISTORIAL', [idPaciente]);

        await this._registrarAuditoria(ctx, {
            idPaciente,
            idMedico: idMedico || callerId,
            solicitanteId: callerId,
            solicitanteRol: rol,
            accion: 'CONSULTAR_HISTORIAL',
            resultado: 'PERMITIDO',
            motivo: `Consulta autorizada (${historiales.length} registros).`,
        });

        return JSON.stringify({
            acceso: true,
            mensaje: 'Acceso Permitido',
            idPaciente,
            historiales,
        });
    }

    /**
     * Consulta auxiliar para verificar el estado de permiso entre un paciente y un médico.
     */
    async verificarPermiso(ctx, idPaciente, idMedico) {
        this._assertNonEmpty({ idPaciente, idMedico });

        const rol = this._getCallerRole(ctx);
        const callerId = this._getCallerId(ctx);

        if (rol === 'paciente' && callerId !== idPaciente) {
            throw new Error('Acceso Denegado: solo el propio paciente puede consultar sus permisos.');
        }
        if (rol === 'medico' && callerId !== idMedico) {
            throw new Error('Acceso Denegado: un médico solo puede verificar su propio permiso.');
        }

        const key = ctx.stub.createCompositeKey('PERMISO', [idPaciente, idMedico]);
        const bytes = await ctx.stub.getState(key);

        if (!bytes || bytes.length === 0) {
            return JSON.stringify({
                idPaciente,
                idMedico,
                activo: false,
                otorgadoEn: null,
                revocadoEn: null,
            });
        }

        return bytes.toString('utf8');
    }

    /**
     * Consulta auxiliar para listar todos los permisos (activos o revocados) de un paciente.
     * Solo permitido para el propio paciente.
     */
    async listarPermisosPaciente(ctx, idPaciente) {
        this._assertNonEmpty({ idPaciente });
        this._assertPatientSelf(ctx, idPaciente, 'listar sus permisos');

        const permisos = await this._getRecordsByPartialKey(ctx, 'PERMISO', [idPaciente]);
        return JSON.stringify(permisos);
    }

    /**
     * Consulta auxiliar para listar el historial de auditoría de un paciente.
     * Solo permitido para el propio paciente.
     */
    async listarAuditoria(ctx, idPaciente) {
        this._assertNonEmpty({ idPaciente });
        this._assertPatientSelf(ctx, idPaciente, 'consultar su log de auditoría');

        const registros = await this._getRecordsByPartialKey(ctx, 'AUDITORIA', [idPaciente]);
        return JSON.stringify(registros);
    }
}

module.exports = EhrContract;
