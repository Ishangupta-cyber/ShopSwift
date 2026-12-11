import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext';

export const Loader = () => <div className="loader" aria-label="Loading" />;

export const Alert = ({ type = 'error', children }) =>
  children ? <div className={`alert alert-${type}`}>{children}</div> : null;

export function StatusBadge({ status }) {
  return <span className={`status status-${status}`}>{status}</span>;
}

export function Pagination({ page, pages, onChange }) {
  if (pages <= 1) return null;
  return (
    <div className="pagination">
      <button className="btn btn-ghost" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        ← Prev
      </button>
      <span className="muted">
        Page {page} of {pages}
      </span>
      <button className="btn btn-ghost" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Next →
      </button>
    </div>
  );
}

/** Redirects to /login (remembering where the user wanted to go) when not signed in. */
export function RequireAuth({ children, admin = false }) {
  const { user, loading, isAdmin } = useAuth();
  const location = useLocation();

  if (loading) return <Loader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin && !isAdmin) return <Navigate to="/" replace />;
  return children;
}
