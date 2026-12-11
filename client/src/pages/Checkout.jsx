import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, errorMessage } from '../api/client';
import { Alert } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { formatPrice } from '../utils';

// mirrors the server rules for display; the server recomputes the real amounts
const FREE_SHIPPING = 999;
const SHIPPING_FEE = 49;
const TAX_RATE = 0.18;

const FIELDS = [
  ['fullName', 'Full name'],
  ['phone', 'Phone'],
  ['address', 'Address'],
  ['city', 'City'],
  ['postalCode', 'Postal code'],
  ['country', 'Country'],
];

export default function Checkout() {
  const { user } = useAuth();
  const { cart, reset } = useCart();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    fullName: user?.name || '',
    phone: '',
    address: '',
    city: '',
    postalCode: '',
    country: 'India',
  });
  const [paymentMethod, setPaymentMethod] = useState('COD');
  const [error, setError] = useState('');
  const [placing, setPlacing] = useState(false);

  if (cart.items.length === 0 && !placing) return <Navigate to="/cart" replace />;

  const itemsPrice = cart.totalPrice;
  const shipping = itemsPrice >= FREE_SHIPPING ? 0 : SHIPPING_FEE;
  const tax = Math.round(itemsPrice * TAX_RATE * 100) / 100;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setPlacing(true);
    try {
      const { data } = await api.post('/orders', { shippingAddress: form, paymentMethod });
      reset();
      navigate(`/orders/${data.order._id}`, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setPlacing(false);
    }
  }

  return (
    <div className="container">
      <h1>Checkout</h1>
      <form className="two-col" onSubmit={handleSubmit}>
        <div className="card form">
          <h3>Shipping address</h3>
          <div className="form-grid">
            {FIELDS.map(([name, label]) => (
              <label key={name} className={name === 'address' ? 'span-2' : ''}>
                {label}
                <input
                  className="input"
                  required
                  value={form[name]}
                  onChange={(e) => setForm({ ...form, [name]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <h3>Payment</h3>
          <div className="radio-row">
            {[['COD', 'Cash on delivery'], ['CARD', 'Card (demo)']].map(([v, label]) => (
              <label key={v} className="radio">
                <input
                  type="radio"
                  name="payment"
                  value={v}
                  checked={paymentMethod === v}
                  onChange={() => setPaymentMethod(v)}
                />
                {label}
              </label>
            ))}
          </div>
        </div>

        <aside className="card summary">
          <h3>Order summary</h3>
          {cart.items.map((i) => (
            <div className="row small" key={i.product._id}>
              <span>{i.product.name} × {i.quantity}</span>
              <span>{formatPrice(i.subtotal)}</span>
            </div>
          ))}
          <hr />
          <div className="row"><span>Items</span><span>{formatPrice(itemsPrice)}</span></div>
          <div className="row"><span>Shipping</span><span>{shipping ? formatPrice(shipping) : 'Free'}</span></div>
          <div className="row"><span>GST (18%)</span><span>{formatPrice(tax)}</span></div>
          <div className="row total"><span>Total</span><span>{formatPrice(itemsPrice + shipping + tax)}</span></div>
          <Alert>{error}</Alert>
          <button className="btn btn-primary btn-block" disabled={placing}>
            {placing ? 'Placing order...' : 'Place order'}
          </button>
        </aside>
      </form>
    </div>
  );
}
