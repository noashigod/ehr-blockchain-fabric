export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '');

async function request(path, options = {}) {
  const { token, headers = {}, ...rest } = options;
  const finalHeaders = { ...headers };
  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: finalHeaders,
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  return { ok: response.ok, status: response.status, data };
}

export async function checkHealth() {
  return request('/api/health');
}

export async function loginUser(id, password) {
  return request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, password }),
  });
}

export async function uploadRecord(token, { idPaciente, fecha, tipo, archivo }) {
  const form = new FormData();
  form.append('idPaciente', idPaciente);
  form.append('fecha', fecha);
  form.append('tipo', tipo);
  form.append('archivo', archivo);

  return request('/api/historiales', {
    method: 'POST',
    token,
    body: form,
  });
}

export async function consultRecords(token, idPaciente) {
  return request(`/api/historiales/${encodeURIComponent(idPaciente)}`, {
    method: 'GET',
    token,
  });
}

export async function fetchDecryptedPdfBlob(token, idPaciente, cid) {
  const response = await fetch(
    `${API_BASE_URL}/api/historiales/${encodeURIComponent(idPaciente)}/descargar/${encodeURIComponent(cid)}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!response.ok) {
    let errorMsg = 'No se pudo descargar el PDF.';
    try {
      const json = await response.json();
      errorMsg = json.mensaje || json.error || errorMsg;
    } catch {
      // keep default
    }
    throw new Error(errorMsg);
  }

  return response.blob();
}

export async function grantPermission(token, idMedico) {
  return request('/api/permisos/otorgar', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idMedico }),
  });
}

export async function revokePermission(token, idMedico) {
  return request('/api/permisos/revocar', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idMedico }),
  });
}

export async function listPermissions(token, idPaciente) {
  return request(`/api/permisos/${encodeURIComponent(idPaciente)}`, {
    method: 'GET',
    token,
  });
}

export async function listAuditLogs(token, idPaciente) {
  return request(`/api/auditoria/${encodeURIComponent(idPaciente)}`, {
    method: 'GET',
    token,
  });
}
