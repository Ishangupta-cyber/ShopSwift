import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

let demoEnabledCache = null; // asked once per page load

export function useDemoEnabled() {
  const [enabled, setEnabled] = useState(demoEnabledCache);
  useEffect(() => {
    if (demoEnabledCache !== null) return;
    api
      .get('/auth/demo')
      .then((res) => (demoEnabledCache = res.data.enabled))
      .catch(() => (demoEnabledCache = false))
      .finally(() => setEnabled(demoEnabledCache));
  }, []);
  return enabled;
}

/** One-click demo buttons. Shopper lands on the shop, admin on the dashboard. */
export function DemoButtons({ compact = false }) {
  const { demoLogin } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  async function go(role) {
    setBusy(role);
    setError('');
    try {
      await demoLogin(role);
      navigate(role === 'admin' ? '/admin' : '/');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <span className={`demo-buttons ${compact ? 'compact' : ''}`}>
      <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => go('shopper')}>
        {busy === 'shopper' ? 'Opening...' : '🛒 Try as shopper'}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => go('admin')}>
        {busy === 'admin' ? 'Opening...' : '🛠 Try as admin (read-only)'}
      </button>
      {error && <span className="text-danger small">{error}</span>}
    </span>
  );
}

export default function DemoBanner() {
  const { user, isDemo, isAdmin, logout } = useAuth();
  const enabled = useDemoEnabled();

  if (isDemo) {
    return (
      <div className="demo-banner demo-active">
        <div className="container demo-inner">
          <span>
            <strong>Demo mode:</strong>{' '}
            {isAdmin
              ? 'you are the read-only demo admin. Browse everything; changes are blocked and customer data is masked.'
              : 'you are the shared demo shopper. Orders are cancelled automatically after 30 minutes.'}
          </span>
          <button className="link-btn" onClick={logout}>Exit demo</button>
        </div>
      </div>
    );
  }

  if (user || !enabled) return null;

  return (
    <div className="demo-banner">
      <div className="container demo-inner">
        <span>👋 <strong>Exploring ShopSwift?</strong> Jump in without signing up:</span>
        <DemoButtons compact />
      </div>
    </div>
  );
}
