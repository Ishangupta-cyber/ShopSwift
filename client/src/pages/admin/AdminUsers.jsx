import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { Alert, Loader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../utils';

export default function AdminUsers() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');

  const load = () =>
    api
      .get('/admin/users')
      .then((res) => setUsers(res.data.users))
      .catch((err) => setError(errorMessage(err)));

  useEffect(() => {
    load();
  }, []);

  async function toggleRole(u) {
    const role = u.role === 'admin' ? 'user' : 'admin';
    if (!window.confirm(`Make ${u.name} ${role === 'admin' ? 'an admin' : 'a regular user'}?`)) return;
    setError('');
    try {
      await api.patch(`/admin/users/${u._id}/role`, { role });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <h1>Users</h1>
      <Alert>{error}</Alert>
      {!users ? (
        <Loader />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th><th /></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u._id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td><span className={`status status-${u.role === 'admin' ? 'paid' : 'pending'}`}>{u.role}</span></td>
                  <td>{formatDate(u.createdAt)}</td>
                  <td>
                    {u._id !== me._id && (
                      <button className="link-btn" onClick={() => toggleRole(u)}>
                        {u.role === 'admin' ? 'Remove admin' : 'Make admin'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
