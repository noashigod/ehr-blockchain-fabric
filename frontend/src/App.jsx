import { useEffect, useState } from 'react';
import { LogOut, Shield, User } from 'lucide-react';
import { checkHealth } from './api';
import LoginView from './components/LoginView';
import DoctorDashboard from './components/DoctorDashboard';
import PatientDashboard from './components/PatientDashboard';
import PdfModal from './components/PdfModal';

export default function App() {
  const [session, setSession] = useState(null); // { token, user }
  const [health, setHealth] = useState({ ok: false, label: 'Verificando conexión...' });
  const [pdfState, setPdfState] = useState(null);

  useEffect(() => {
    let active = true;

    const pollHealth = async () => {
      try {
        const res = await checkHealth();
        if (!active) return;
        if (res.ok && res.data?.status === 'ok') {
          setHealth({
            ok: true,
            label: `API + IPFS v${res.data.ipfsVersion || 'OK'}`,
          });
        } else {
          setHealth({ ok: false, label: 'Servicio degradado' });
        }
      } catch {
        if (active) {
          setHealth({ ok: false, label: 'Backend desconectado' });
        }
      }
    };

    pollHealth();
    const timer = setInterval(pollHealth, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const handleClosePdf = () => {
    if (pdfState?.url) {
      URL.revokeObjectURL(pdfState.url);
    }
    setPdfState(null);
  };

  const handleLogout = () => {
    handleClosePdf();
    setSession(null);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Shield size={22} />
          </div>
          <div>
            <h1>MediChain EHR</h1>
            <p>Historiales Médicos Electrónicos · Hyperledger Fabric 2.5 + IPFS</p>
          </div>
        </div>

        <div className="topbar-right">
          <div className="health-pill" title="Estado de conexión con Backend API e IPFS">
            <span className={`health-dot ${health.ok ? 'ok' : 'err'}`} />
            <span>{health.label}</span>
          </div>

          {session && (
            <>
              <div className="user-pill">
                <User size={15} />
                <strong>{session.user.id}</strong>
                <span className="role-tag">{session.user.rol}</span>
              </div>
              <button type="button" className="btn btn-ghost-light" onClick={handleLogout}>
                <LogOut size={15} />
                Cerrar sesión
              </button>
            </>
          )}
        </div>
      </header>

      <main className="main-content">
        {!session ? (
          <LoginView onLoginSuccess={setSession} />
        ) : session.user.rol === 'medico' ? (
          <DoctorDashboard
            token={session.token}
            user={session.user}
            onOpenPdf={setPdfState}
          />
        ) : (
          <PatientDashboard
            token={session.token}
            user={session.user}
            onOpenPdf={setPdfState}
          />
        )}
      </main>

      <PdfModal pdfState={pdfState} onClose={handleClosePdf} />
    </div>
  );
}
