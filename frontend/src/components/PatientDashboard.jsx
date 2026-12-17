import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import {
  consultRecords,
  fetchDecryptedPdfBlob,
  grantPermission,
  listAuditLogs,
  listPermissions,
  revokePermission,
} from '../api';

const MANAGED_DOCTORS = ['medico1', 'medico2'];

export default function PatientDashboard({ token, user, onOpenPdf }) {
  const [records, setRecords] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyDoctor, setBusyDoctor] = useState('');
  const [downloadingCid, setDownloadingCid] = useState('');
  const [feedback, setFeedback] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [recRes, permRes, auditRes] = await Promise.all([
        consultRecords(token, user.id),
        listPermissions(token, user.id),
        listAuditLogs(token, user.id),
      ]);

      if (recRes.ok && recRes.data?.historiales) {
        setRecords(recRes.data.historiales);
      }
      if (permRes.ok && Array.isArray(permRes.data?.permisos)) {
        setPermissions(permRes.data.permisos);
      }
      if (auditRes.ok && Array.isArray(auditRes.data?.auditoria)) {
        const sorted = [...auditRes.data.auditoria].sort((a, b) =>
          (b.timestamp || '').localeCompare(a.timestamp || '')
        );
        setAuditLogs(sorted);
      }
    } catch {
      setFeedback({ type: 'danger', message: 'Error al cargar los datos desde Hyperledger Fabric.' });
    } finally {
      setLoading(false);
    }
  }, [token, user.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const isDoctorAuthorized = (doctorId) => {
    const found = permissions.find((p) => p.idMedico === doctorId);
    return found?.activo === true;
  };

  const handleTogglePermission = async (doctorId, grant) => {
    setBusyDoctor(doctorId);
    setFeedback(null);
    try {
      const res = grant
        ? await grantPermission(token, doctorId)
        : await revokePermission(token, doctorId);

      if (!res.ok) {
        setFeedback({ type: 'danger', message: res.data?.error || 'Error al actualizar permiso.' });
        return;
      }

      setFeedback({
        type: 'success',
        message: grant
          ? `Permiso otorgado a ${doctorId} (txId: ${res.data.txId})`
          : `Permiso revocado a ${doctorId} (txId: ${res.data.txId})`,
      });
      await loadAll();
    } catch {
      setFeedback({ type: 'danger', message: 'Error de red al actualizar permiso.' });
    } finally {
      setBusyDoctor('');
    }
  };

  const handlePdfAction = async (rec, mode) => {
    setDownloadingCid(rec.cid);
    try {
      const blob = await fetchDecryptedPdfBlob(token, user.id, rec.cid);
      const url = URL.createObjectURL(blob);
      const filename = `${rec.tipo.replace(/\s+/g, '_')}_${rec.idPaciente}.pdf`;

      if (mode === 'view') {
        onOpenPdf({
          url,
          title: `${rec.tipo} — ${rec.idPaciente}`,
          filename,
          cid: rec.cid,
        });
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (err) {
      setFeedback({ type: 'danger', message: err.message });
    } finally {
      setDownloadingCid('');
    }
  };

  return (
    <div className="stack">
      {feedback && (
        <div className={`alert ${feedback.type === 'success' ? 'alert-success' : 'alert-danger'}`} style={{ marginTop: 0 }}>
          {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          <div style={{ wordBreak: 'break-all' }}>{feedback.message}</div>
        </div>
      )}

      {/* Gestión de Permisos */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <ShieldCheck size={20} color="#0d9488" />
            Gestión de Permisos de Lectura (ABAC)
          </h2>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} />
            Actualizar
          </button>
        </div>

        <div className="perm-grid">
          {MANAGED_DOCTORS.map((docId) => {
            const active = isDoctorAuthorized(docId);
            const isBusy = busyDoctor === docId;
            return (
              <div key={docId} className="perm-card">
                <div className="perm-top">
                  <div>
                    <strong style={{ fontSize: '0.98rem', color: '#0f2942' }}>{docId}</strong>
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Médico registrado · Org1MSP</div>
                  </div>
                  <span className={`badge ${active ? 'badge-ok' : 'badge-neutral'}`}>
                    {active ? 'Autorizado' : 'Sin permiso'}
                  </span>
                </div>

                <div className="actions-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={active || isBusy}
                    onClick={() => handleTogglePermission(docId, true)}
                  >
                    <Unlock size={14} />
                    {isBusy && !active ? 'Otorgando...' : 'Otorgar Permiso'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={!active || isBusy}
                    onClick={() => handleTogglePermission(docId, false)}
                  >
                    <Lock size={14} />
                    {isBusy && active ? 'Revocando...' : 'Revocar Permiso'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Mis Historiales Médicos */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <FileText size={20} color="#0d9488" />
            Mis Historiales Médicos ({records.length})
          </h2>
          <span className="badge badge-neutral">Propietario: {user.id}</span>
        </div>

        {records.length === 0 ? (
          <div className="empty-state">
            {loading ? 'Cargando historiales desde Hyperledger Fabric...' : 'No tienes historiales registrados.'}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Fecha</th>
                  <th>Registrado por</th>
                  <th>CID (IPFS)</th>
                  <th>PDF Descifrado</th>
                </tr>
              </thead>
              <tbody>
                {records.map((rec) => (
                  <tr key={rec.idHistorial}>
                    <td><strong>{rec.tipo}</strong></td>
                    <td>{rec.fecha}</td>
                    <td>{rec.idMedico}</td>
                    <td>
                      <span className="mono-box" title={rec.cid}>
                        {rec.cid.slice(0, 14)}…{rec.cid.slice(-6)}
                      </span>
                    </td>
                    <td>
                      <div className="actions-row">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={downloadingCid === rec.cid}
                          onClick={() => handlePdfAction(rec, 'view')}
                        >
                          <Eye size={14} />
                          Visualizar
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={downloadingCid === rec.cid}
                          onClick={() => handlePdfAction(rec, 'download')}
                        >
                          <Download size={14} />
                          Descargar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Auditoría On-Chain */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <ClipboardList size={20} color="#0d9488" />
            Auditoría Inmutable de Accesos ({auditLogs.length})
          </h2>
          <span className="badge badge-neutral">
            <Activity size={13} />
            Ledger CouchDB
          </span>
        </div>

        {auditLogs.length === 0 ? (
          <div className="empty-state">Aún no hay eventos de auditoría registrados.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha / Hora (UTC)</th>
                  <th>Solicitante</th>
                  <th>Resultado</th>
                  <th>Detalle</th>
                  <th>txId</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log, idx) => (
                  <tr key={`${log.txId}-${idx}`}>
                    <td style={{ whiteSpace: 'nowrap' }}>{log.timestamp?.replace('T', ' ').slice(0, 19)}</td>
                    <td>
                      <strong>{log.solicitanteId}</strong>{' '}
                      <span style={{ color: '#64748b', fontSize: '0.78rem' }}>({log.solicitanteRol})</span>
                    </td>
                    <td>
                      <span className={`badge ${log.resultado === 'PERMITIDO' ? 'badge-ok' : 'badge-err'}`}>
                        {log.resultado}
                      </span>
                    </td>
                    <td>{log.motivo}</td>
                    <td>
                      <span className="mono-box" title={log.txId}>
                        {log.txId?.slice(0, 12)}…
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
