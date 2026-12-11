import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { errorMessage } from '../api/client';
import { Alert } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { formatPrice, PLACEHOLDER_IMG } from '../utils';

export default function Cart() {
  const { user } = useAuth();
  const { cart, update, remove, busy } = useCart();
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const act = (fn) => async (...args) => {
    setError('');
    try {
      await fn(...args);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (!user) {
    return (
      <div className="container empty">
        <p>Please <Link to="/login" state={{ from: '/cart' }}>log in</Link> to view your cart.</p>
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="container empty">
        <h2>Your cart is empty</h2>
        <Link to="/" className="btn btn-primary">Start shopping</Link>
      </div>
    );
  }

  const hasStockIssue = cart.items.some((i) => !i.inStock);

  return (
    <div className="container">
      <h1>Shopping Cart</h1>
      <Alert>{error}</Alert>
      <div className="two-col">
        <div className="card list">
          {cart.items.map(({ product, quantity, subtotal, inStock }) => (
            <div key={product._id} className="cart-row">
              <img src={product.images[0] || PLACEHOLDER_IMG} alt={product.name} />
              <div className="grow">
                <Link to={`/product/${product.slug}`}>{product.name}</Link>
                <div className="muted small">{formatPrice(product.price)} each</div>
                {!inStock && <div className="text-danger small">Only {product.stock} in stock</div>}
              </div>
              <select
                className="input qty"
                value={quantity}
                disabled={busy}
                onChange={(e) => act(update)(product._id, +e.target.value)}
              >
                {Array.from({ length: Math.max(Math.min(product.stock, 10), quantity) }, (_, i) => (
                  <option key={i + 1} value={i + 1}>{i + 1}</option>
                ))}
              </select>
              <strong className="subtotal">{formatPrice(subtotal)}</strong>
              <button className="btn btn-ghost" disabled={busy} onClick={() => act(remove)(product._id)}>
                ✕
              </button>
            </div>
          ))}
        </div>

        <aside className="card summary">
          <h3>Summary</h3>
          <div className="row"><span>Items ({cart.totalItems})</span><span>{formatPrice(cart.totalPrice)}</span></div>
          <p className="muted small">Shipping and tax calculated at checkout.</p>
          <button
            className="btn btn-primary btn-block"
            disabled={busy || hasStockIssue}
            onClick={() => navigate('/checkout')}
          >
            Proceed to checkout
          </button>
        </aside>
      </div>
    </div>
  );
}
