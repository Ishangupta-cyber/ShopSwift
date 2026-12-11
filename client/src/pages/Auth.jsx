import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { errorMessage } from '../api/client';
import { DemoButtons, useDemoEnabled } from '../components/DemoBanner';
import { Alert } from '../components/ui';
import { useAuth } from '../context/AuthContext';

/** Shared login / register page. */
export default function Auth({ mode }) {
  const isLogin = mode === 'login';
  const { user, login, register } = useAuth();
  const demoEnabled = useDemoEnabled();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || '/';

  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to={from} replace />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (isLogin) await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container auth-page">
      <form className="card form auth-card" onSubmit={handleSubmit}>
        <h1>{isLogin ? 'Welcome back' : 'Create account'}</h1>
        {!isLogin && (
          <label>
            Name
            <input className="input" required minLength={2} value={form.name} onChange={set('name')} />
          </label>
        )}
        <label>
          Email
          <input className="input" type="email" required value={form.email} onChange={set('email')} />
        </label>
        <label>
          Password
          <input
            className="input"
            type="password"
            required
            minLength={isLogin ? 1 : 6}
            value={form.password}
            onChange={set('password')}
          />
        </label>
        <Alert>{error}</Alert>
        <button className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? 'Please wait...' : isLogin ? 'Log in' : 'Sign up'}
        </button>
        <p className="muted small center">
          {isLogin ? (
            <>New here? <Link to="/register" state={location.state}>Create an account</Link></>
          ) : (
            <>Already have an account? <Link to="/login" state={location.state}>Log in</Link></>
          )}
        </p>
        {demoEnabled && (
          <div className="demo-box">
            <span className="muted small">Just looking around? No sign-up needed:</span>
            <DemoButtons />
          </div>
        )}
      </form>
    </div>
  );
}
