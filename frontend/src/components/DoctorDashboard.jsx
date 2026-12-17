import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FilePlus2,
  FileSearch,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { consultRecords, fetchDecryptedPdfBlob, uploadRecord } from '../api';

export default function DoctorDashboard({ token, user, onOpenPdf }) {
  // CU1: Registrar historial
  const [idPacienteUpload, setIdPacienteUpload] = useState('paciente1');
  const [fecha, setFecha] = useState('2026-12-16');
  const [tipo, setTipo] = useState('Laboratorio Clínico');
  const [archivo, setArchivo] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(null);
  const [uploadError, setUploadError] = useState('');

  // CU2: Consultar historial
  const [idPacienteSearch, setIdPacienteSearch] = useState('paciente1');
  const [searching, setSearching] = useState(false);
  const [records, setRecords] = useState([]);
  const [searchStatus, setSearchStatus] = useState(null); // { type: 'ok' | 'denied' | 'error', message, txId }
  const [downloadingCid, setDownloadingCid] = useState('');

  const handleUpload = async (e) => {
    e.preventDefault();
    setUploadError('');
    setUploadSuccess(null);

    if (!archivo) {
      setUploadError('Selecciona un archivo PDF antes de enviar.');
      return;
    }

    setUploading(true);
    try {
      const res = await uploadRecord(token, {
        idPaciente: idPacienteUpload.trim(),
        fecha,
        tipo: tipo.trim(),
        archivo,
      });

      if (!res.ok) {
        setUploadError(res.data?.error || 'Error al registrar historial.');
        return;
      }

      setUploadSuccess(res.data);
      setArchivo(null);
      const fileInput = document.getElementById('pdf-file-input');
      if (fileInput) fileInput.value = '';
    } catch {
      setUploadError('Error de red al subir el historial.');
    } finally {
      setUploading(false);
    }
  };

  const handleConsult = async (e) => {
    e.preventDefault();
    setSearching(true);
    setSearchStatus(null);
    setRecords([]);

    try {
      const res = await consultRecords(token, idPacienteSearch.trim());
      if (res.status === 403 || res.data?.acceso === false) {
        setSearchStatus({
          type: 'denied',
          message: res.data?.mensaje || 'Acceso Denegado',
          txId: res.data?.txId || '',
        });
        return;
      }
      if (!res.ok) {
        setSearchStatus({
          type: 'error',
          message: res.data?.error || 'No se pudo consultar el historial.',
        });
        return;
      }

      setRecords(res.data.historiales || []);
      setSearchStatus({
        type: 'ok',
        message: `Acceso Permitido (${(res.data.historiales || []).length} registros encontrados)`,
        txId: res.data.txId || '',
      });
    } catch {
      setSearchStatus({
        type: 'error',
        message: 'Error de conexión con el Backend.',
      });
    } finally {
      setSearching(false);
    }
  };

  const handlePdfAction = async (record, mode) => {
    setDownloadingCid(record.cid);
    try {
      const blob = await fetchDecryptedPdfBlob(token, record.idPaciente, record.cid);
      const url = URL.createObjectURL(blob);
      const filename = `${record.tipo.replace(/\s+/g, '_')}_${record.idPaciente}.pdf`;

      if (mode === 'view') {
        onOpenPdf({
          url,
          title: `${record.tipo} — ${record.idPaciente}`,
          filename,
          cid: record.cid,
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
      setSearchStatus({
        type: 'denied',
        message: err.message || 'Acceso Denegado',
      });
    } finally {
      setDownloadingCid('');
    }
  };

  return (
    <div className="grid-2">
      {/* CU1: Registrar Historial */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <FilePlus2 size={20} color="#0d9488" />
            CU1 · Registrar Nuevo Historial
          </h2>
          <span className="badge badge-neutral">Cifrado AES-256 + IPFS</span>
        </div>

        <form onSubmit={handleUpload}>
          <div className="form-group">
            <label htmlFor="upload-paciente">ID del Paciente</label>
            <input
              id="upload-paciente"
              className="input"
              value={idPacienteUpload}
              onChange={(e) => setIdPacienteUpload(e.target.value)}
              placeholder="Ej. paciente1"
              required
            />
          </div>

          <div className="grid-2" style={{ gap: '0.8rem', gridTemplateColumns: '1fr 1fr' }}>
            <div className="form-group">
              <label htmlFor="upload-fecha">Fecha del Examen</label>
              <input
                id="upload-fecha"
                className="input"
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="upload-tipo">Tipo de Examen</label>
              <input
                id="upload-tipo"
                className="input"
                list="tipos-examen"
                value={tipo}
                onChange={(e) => setTipo(e.target.value)}
                placeholder="Ej. Hemograma"
                required
              />
              <datalist id="tipos-examen">
                <option value="Laboratorio Clínico" />
                <option value="Hemograma Completo" />
                <option value="Radiografía de Tórax" />
                <option value="Resonancia Magnética" />
                <option value="Informe de Cardiología" />
              </datalist>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="pdf-file-input">Archivo Médico (PDF)</label>
            <div className="file-drop">
              <input
                id="pdf-file-input"
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setArchivo(e.target.files?.[0] || null)}
                required
              />
              {archivo && (
                <div style={{ marginTop: '0.45rem', color: '#0f2942', fontWeight: 600 }}>
                  Seleccionado: {archivo.name} ({Math.round(archivo.size / 1024) || 1} KB)
                </div>
              )}
            </div>
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={uploading}>
            <Upload size={16} />
            {uploading ? 'Cifrando, subiendo a IPFS y firmando en Fabric...' : `Registrar como ${user.id}`}
          </button>
        </form>

        {uploadError && (
          <div className="alert alert-danger">
            <AlertTriangle size={18} />
            <div>{uploadError}</div>
          </div>
        )}

        {uploadSuccess && (
          <div className="alert alert-success">
            <CheckCircle2 size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ width: '100%' }}>
              <strong>Historial cifrado y registrado en Blockchain</strong>
              <div style={{ marginTop: '0.45rem', display: 'grid', gap: '0.35rem' }}>
                <div>
                  <span style={{ fontWeight: 600 }}>CID (IPFS): </span>
                  <span className="mono-box">{uploadSuccess.cid}</span>
                </div>
                <div>
                  <span style={{ fontWeight: 600 }}>txId (Fabric): </span>
                  <span className="mono-box">{uploadSuccess.txId}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* CU2: Consultar Historial */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <FileSearch size={20} color="#0d9488" />
            CU2 · Consultar Historial de Paciente
          </h2>
          <span className="badge badge-neutral">Control ABAC</span>
        </div>

        <form onSubmit={handleConsult} className="search-row">
          <input
            id="search-paciente"
            className="input"
            value={idPacienteSearch}
            onChange={(e) => setIdPacienteSearch(e.target.value)}
            placeholder="ID del paciente (ej. paciente1)"
            required
          />
          <button type="submit" className="btn btn-navy" disabled={searching}>
            <FileSearch size={16} />
            {searching ? 'Consultando...' : 'Consultar'}
          </button>
        </form>

        {searchStatus?.type === 'denied' && (
          <div className="alert alert-danger" role="alert">
            <ShieldAlert size={22} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong style={{ fontSize: '1rem', display: 'block' }}>Acceso Denegado</strong>
              <span>
                No tienes permiso activo del paciente <strong>{idPacienteSearch}</strong>. Este
                intento fallido quedó registrado en el log inmutable de auditoría en Hyperledger Fabric.
              </span>
              {searchStatus.txId && (
                <div style={{ marginTop: '0.45rem' }}>
                  <span style={{ fontWeight: 600 }}>txId Auditoría: </span>
                  <span className="mono-box">{searchStatus.txId}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {searchStatus?.type === 'error' && (
          <div className="alert alert-danger">
            <AlertTriangle size={18} />
            <div>{searchStatus.message}</div>
          </div>
        )}

        {searchStatus?.type === 'ok' && (
          <div className="alert alert-success">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>{searchStatus.message}</strong>
              {searchStatus.txId && (
                <div style={{ marginTop: '0.3rem' }}>
                  <span>txId consulta: </span>
                  <span className="mono-box">{searchStatus.txId}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {records.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Fecha</th>
                  <th>Médico</th>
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

        {searchStatus?.type === 'ok' && records.length === 0 && (
          <div className="empty-state">Este paciente aún no tiene historiales médicos registrados.</div>
        )}
      </section>
    </div>
  );
}
