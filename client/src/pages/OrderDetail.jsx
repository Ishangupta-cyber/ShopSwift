import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api/client';
import { Alert, Loader, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatPrice, PLACEHOLDER_IMG } from '../utils';

export default function OrderDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get(`/orders/${id}`)
      .then((res) => setOrder(res.data.order))
      .catch((err) => setError(errorMessage(err)));
  }, [id]);

  async function action(path, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.patch(`/orders/${id}/${path}`);
      setOrder((prev) => ({ ...data.order, user: prev.user }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!order) return error ? <div className="container"><Alert>{error}</Alert></div> : <Loader />;

  const isOwner = order.user._id === user?._id;
  const a = order.shippingAddress;

  return (
    <div className="container">
      <Link to={isOwner ? '/orders' : '/admin/orders'} className="back-link">← Back to orders</Link>
      <div className="order-head">
        <h1>Order #{order._id.slice(-8)}</h1>
        <StatusBadge status={order.status} />
      </div>
      <p className="muted">Placed on {formatDate(order.createdAt)}</p>
      <Alert>{error}</Alert>

      <div className="two-col">
        <div className="card list">
          {order.items.map((i) => (
            <div key={i.product} className="cart-row">
              <img src={i.image || PLACEHOLDER_IMG} alt={i.name} />
              <div className="grow">
                <div>{i.name}</div>
                <div className="muted small">{formatPrice(i.price)} × {i.quantity}</div>
              </div>
              <strong>{formatPrice(i.price * i.quantity)}</strong>
            </div>
          ))}
          <div className="address">
            <h4>Shipping to</h4>
            <p>
              {a.fullName}, {a.phone}<br />
              {a.address}, {a.city} {a.postalCode}, {a.country}
            </p>
          </div>
        </div>

        <aside className="card summary">
          <h3>Payment</h3>
          <div className="row"><span>Method</span><span>{order.paymentMethod}</span></div>
          <div className="row"><span>Items</span><span>{formatPrice(order.itemsPrice)}</span></div>
          <div className="row"><span>Shipping</span><span>{order.shippingPrice ? formatPrice(order.shippingPrice) : 'Free'}</span></div>
          <div className="row"><span>GST</span><span>{formatPrice(order.taxPrice)}</span></div>
          <div className="row total"><span>Total</span><span>{formatPrice(order.totalPrice)}</span></div>
          {order.paidAt && <p className="text-ok small">Paid on {formatDate(order.paidAt)}</p>}

          {isOwner && order.status === 'pending' && order.paymentMethod === 'CARD' && (
            <button className="btn btn-primary btn-block" disabled={busy} onClick={() => action('pay')}>
              Pay now (demo)
            </button>
          )}
          {['pending', 'paid'].includes(order.status) && (
            <button
              className="btn btn-danger btn-block"
              disabled={busy}
              onClick={() => action('cancel', 'Cancel this order?')}
            >
              Cancel order
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
