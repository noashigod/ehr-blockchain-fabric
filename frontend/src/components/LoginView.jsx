import { useState } from 'react';
import { AlertTriangle, KeyRound, Lock, ShieldCheck, Stethoscope, User } from 'lucide-react';
import { loginUser } from '../api';

const DEMO_ACCOUNTS = [
  { id: 'medico1', password: 'medico1pw', rol: 'Médico (Org1)', icon: Stethoscope },
  { id: 'medico2', password: 'medico2pw', rol: 'Médico sin permiso', icon: Stethoscope },
  { id: 'paciente1', password: 'paciente1pw', rol: 'Paciente (Dueño)', icon: User },
];

export default function LoginView({ onLoginSuccess }) {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await loginUser(id.trim(), password);
      if (!res.ok) {
        setError(res.data?.error || 'Credenciales inválidas.');
        return;
      }
      onLoginSuccess(res.data);
    } catch {
      setError('No se pudo conectar con el servidor Backend.');
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (acc) => {
    setId(acc.id);
    setPassword(acc.password);
    setError('');
  };

  return (
    <div className="login-wrapper">
      <div className="card">
        <div className="card-header" style={{ marginBottom: '0.6rem' }}>
          <h2 className="card-title">
            <ShieldCheck size={22} color="#0d9488" />
            Acceso al Portal EHR
          </h2>
        </div>
        <p className="login-subtitle">
          Autenticación con certificado digital X.509 alojado en la Wallet de Hyperledger Fabric.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-id">ID de Usuario</label>
            <input
              id="login-id"
              className="input"
              type="text"
              placeholder="Ej. medico1 o paciente1"
              value={id}
              onChange={(e) => setId(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="login-password">Contraseña</label>
            <input
              id="login-password"
              className="input"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {error && (
            <div className="alert alert-danger" style={{ marginBottom: '1rem', marginTop: 0 }}>
              <AlertTriangle size={18} />
              <div>{error}</div>
            </div>
          )}

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
            <Lock size={16} />
            {loading ? 'Validando identidad...' : 'Iniciar Sesión'}
          </button>
        </form>

        <div className="demo-box">
          <p className="demo-title">
            <KeyRound size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            Llenado rápido (Cuentas Demo CA Org1)
          </p>
          <div className="demo-grid">
            {DEMO_ACCOUNTS.map((acc) => {
              const Icon = acc.icon;
              return (
                <button
                  key={acc.id}
                  type="button"
                  className="demo-btn"
                  onClick={() => fillDemo(acc)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Icon size={14} color="#0d9488" />
                    <strong>{acc.id}</strong>
                  </div>
                  <span>{acc.rol}</span>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.7rem' }}>{acc.password}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
