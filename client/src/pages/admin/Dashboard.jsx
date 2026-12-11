import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { Alert, Loader, StatusBadge } from '../../components/ui';
import { formatDate, formatPrice } from '../../utils';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/admin/stats')
      .then((res) => setStats(res.data.stats))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stats) return <Loader />;

  const tiles = [
    ['Revenue', formatPrice(stats.revenue)],
    ['Orders', stats.orders],
    ['Products', stats.products],
    ['Users', stats.users],
  ];

  return (
    <>
      <h1>Dashboard</h1>
      <div className="stats">
        {tiles.map(([label, value]) => (
          <div key={label} className="card stat">
            <span className="muted small">{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>

      <div className="status-strip">
        {Object.entries(stats.statusCounts).map(([status, count]) => (
          <span key={status}><StatusBadge status={status} /> {count}</span>
        ))}
      </div>

      <div className="two-col even">
        <div className="card">
          <h3>Recent orders</h3>
          {stats.recentOrders.length === 0 && <p className="muted">No orders yet.</p>}
          {stats.recentOrders.map((o) => (
            <Link key={o._id} to={`/orders/${o._id}`} className="row link-row">
              <span>{o.user?.name ?? 'Deleted user'} · {formatDate(o.createdAt)}</span>
              <span>{formatPrice(o.totalPrice)} <StatusBadge status={o.status} /></span>
            </Link>
          ))}
        </div>
        <div className="card">
          <h3>Low stock (≤ 5)</h3>
          {stats.lowStock.length === 0 && <p className="muted">All products well stocked.</p>}
          {stats.lowStock.map((p) => (
            <Link key={p._id} to={`/admin/products/${p._id}`} className="row link-row">
              <span>{p.name}</span>
              <span className={p.stock === 0 ? 'text-danger' : 'text-warn'}>{p.stock} left</span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
