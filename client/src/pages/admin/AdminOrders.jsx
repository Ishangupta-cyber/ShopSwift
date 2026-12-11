import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { Alert, Loader, Pagination, StatusBadge } from '../../components/ui';
import { formatDate, formatPrice } from '../../utils';

const STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];
const NEXT = {
  pending: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export default function AdminOrders() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const q = new URLSearchParams({ page });
    if (status) q.set('status', status);
    api
      .get(`/orders?${q}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(errorMessage(err)));
  }, [page, status]);

  useEffect(() => {
    load();
  }, [load]);

  async function changeStatus(orderId, next) {
    if (!next) return;
    setError('');
    try {
      await api.patch(`/orders/${orderId}/status`, { status: next });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Orders</h1>
        <select
          className="input auto"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      <Alert>{error}</Alert>
      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr><th>Order</th><th>Customer</th><th>Date</th><th>Total</th><th>Status</th><th>Update</th></tr>
              </thead>
              <tbody>
                {data.orders.length === 0 && (
                  <tr><td colSpan={6} className="muted center">No orders found</td></tr>
                )}
                {data.orders.map((o) => (
                  <tr key={o._id}>
                    <td><Link className="mono" to={`/orders/${o._id}`}>#{o._id.slice(-8)}</Link></td>
                    <td>{o.user?.name ?? '—'}<div className="muted small">{o.user?.email}</div></td>
                    <td>{formatDate(o.createdAt)}</td>
                    <td>{formatPrice(o.totalPrice)}</td>
                    <td><StatusBadge status={o.status} /></td>
                    <td>
                      {NEXT[o.status].length > 0 ? (
                        <select className="input auto" value="" onChange={(e) => changeStatus(o._id, e.target.value)}>
                          <option value="">Move to...</option>
                          {NEXT[o.status].map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      ) : (
                        <span className="muted small">Final</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={setPage} />
        </>
      )}
    </>
  );
}
