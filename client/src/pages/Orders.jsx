import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api/client';
import { Alert, Loader, StatusBadge } from '../components/ui';
import { formatDate, formatPrice } from '../utils';

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/orders/mine')
      .then((res) => setOrders(res.data.orders))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  if (error) return <div className="container"><Alert>{error}</Alert></div>;
  if (!orders) return <Loader />;

  return (
    <div className="container">
      <h1>My Orders</h1>
      {orders.length === 0 ? (
        <p className="empty">You haven't placed any orders yet. <Link to="/">Shop now</Link></p>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr><th>Order</th><th>Date</th><th>Items</th><th>Total</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o._id}>
                  <td className="mono">#{o._id.slice(-8)}</td>
                  <td>{formatDate(o.createdAt)}</td>
                  <td>{o.items.reduce((n, i) => n + i.quantity, 0)}</td>
                  <td>{formatPrice(o.totalPrice)}</td>
                  <td><StatusBadge status={o.status} /></td>
                  <td><Link to={`/orders/${o._id}`}>View</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
