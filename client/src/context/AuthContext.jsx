import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshSession, setAccessToken, setSessionExpiredHandler } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // restore session on page load using the refresh cookie
  useEffect(() => {
    setSessionExpiredHandler(() => setUser(null));
    refreshSession()
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const handleAuth = (data) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  };

  const login = useCallback(
    async (email, password) => handleAuth((await api.post('/auth/login', { email, password })).data),
    []
  );

  const register = useCallback(
    async (name, email, password) =>
      handleAuth((await api.post('/auth/register', { name, email, password })).data),
    []
  );

  // one-click shared demo account: role is 'shopper' or 'admin' (read-only)
  const demoLogin = useCallback(
    async (role) => handleAuth((await api.post('/auth/demo', { role })).data),
    []
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      isAdmin: user?.role === 'admin',
      isDemo: Boolean(user?.isDemo),
      login,
      register,
      demoLogin,
      logout,
    }),
    [user, loading, login, register, demoLogin, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
