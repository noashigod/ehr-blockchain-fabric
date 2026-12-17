import { Download, FileText, X } from 'lucide-react';

export default function PdfModal({ pdfState, onClose }) {
  if (!pdfState) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Visor de PDF descifrado">
      <div className="modal-card">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <FileText size={18} />
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{pdfState.title}</div>
              <div style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>
                Descifrado en memoria con AES-256-GCM · CID: {pdfState.cid}
              </div>
            </div>
          </div>
          <div className="actions-row">
            <a
              href={pdfState.url}
              download={pdfState.filename}
              className="btn btn-primary btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <Download size={15} />
              Descargar
            </a>
            <button type="button" className="btn btn-ghost-light btn-sm" onClick={onClose}>
              <X size={15} />
              Cerrar
            </button>
          </div>
        </div>
        <div className="modal-body">
          <iframe title={pdfState.title} src={pdfState.url} className="modal-iframe" />
        </div>
      </div>
    </div>
  );
}
