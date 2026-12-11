import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage } from '../api/client';
import { Alert, Loader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useFlashStock, useServerNow } from '../realtime';
import { formatPrice, PLACEHOLDER_IMG } from '../utils';

const ADDRESS_KEY = 'shopswift:flash-address';
const ADDRESS_FIELDS = [
  ['fullName', 'Full name'],
  ['phone', 'Phone'],
  ['address', 'Address'],
  ['city', 'City'],
  ['postalCode', 'Postal code'],
  ['country', 'Country'],
];

function countdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const hms = [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  return d ? `${d}d ${hms}` : hms;
}

function loadAddress(user) {
  try {
    const saved = JSON.parse(localStorage.getItem(ADDRESS_KEY));
    if (saved) return saved;
  } catch {
    /* corrupted entry: start fresh */
  }
  return { fullName: user?.name ?? '' };
}

export default function FlashSales() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [address, setAddress] = useState(() => ({ country: 'India', ...loadAddress(user) }));
  const [showAddress, setShowAddress] = useState(false);
  const [qty, setQty] = useState({});
  const [buying, setBuying] = useState(null);
  const [saleErrors, setSaleErrors] = useState({});

  useEffect(() => {
    api
      .get('/flash-sales')
      .then((res) => setData(res.data))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const sales = data?.sales ?? [];
  const stock = useFlashStock(sales);
  const now = useServerNow(data?.serverTime);
  const addressComplete = ADDRESS_FIELDS.every(([k]) => address[k]?.trim());

  function saveAddress(e) {
    e.preventDefault();
    localStorage.setItem(ADDRESS_KEY, JSON.stringify(address));
    setShowAddress(false);
  }

  async function buy(sale) {
    if (!user) return navigate('/login', { state: { from: '/flash-sales' } });
    if (!addressComplete) return setShowAddress(true);
    setBuying(sale._id);
    setSaleErrors((e) => ({ ...e, [sale._id]: '' }));
    try {
      const { data: res } = await api.post(`/flash-sales/${sale._id}/claim`, {
        quantity: qty[sale._id] ?? 1,
        shippingAddress: address,
        paymentMethod: 'COD',
      });
      navigate(`/orders/${res.order._id}`);
    } catch (err) {
      setSaleErrors((e) => ({ ...e, [sale._id]: errorMessage(err) }));
      setBuying(null);
    }
  }

  if (error) return <div className="container"><Alert>{error}</Alert></div>;
  if (!data) return <Loader />;

  return (
    <div className="container">
      <section className="hero flash-hero">
        <h1>⚡ Flash Sales</h1>
        <p className="muted">Huge discounts, very limited stock. Stock updates live as people buy.</p>
      </section>

      {user && (
        <div className="card address-bar">
          {addressComplete && !showAddress ? (
            <>
              <span>
                Delivering to <strong>{address.fullName}</strong>, {address.city} {address.postalCode}
              </span>
              <button className="link-btn" onClick={() => setShowAddress(true)}>Change</button>
            </>
          ) : (
            <form className="form address-form" onSubmit={saveAddress}>
              <strong>Save your delivery address first, so you can buy in one click when the sale starts.</strong>
              <div className="form-grid">
                {ADDRESS_FIELDS.map(([k, label]) => (
                  <label key={k} className={k === 'address' ? 'span-2' : ''}>
                    {label}
                    <input
                      className="input"
                      required
                      value={address[k] ?? ''}
                      onChange={(e) => setAddress({ ...address, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <button className="btn btn-primary">Save address</button>
            </form>
          )}
        </div>
      )}

      {sales.length === 0 ? (
        <p className="empty">No flash sales right now. Check back soon!</p>
      ) : (
        <div className="flash-grid">
          {sales.map((sale) => {
            const p = sale.product;
            const starts = new Date(sale.startsAt).getTime();
            const ends = new Date(sale.endsAt).getTime();
            const status = now < starts ? 'upcoming' : now < ends ? 'live' : 'ended';
            const remaining = stock[sale._id]?.remaining ?? sale.remaining ?? sale.quantity;
            const soldPct = Math.round(((sale.quantity - remaining) / sale.quantity) * 100);
            const off = Math.round((1 - sale.salePrice / p.price) * 100);
            const soldOut = remaining <= 0;
            const maxQty = Math.max(1, Math.min(sale.perUserLimit, remaining));

            return (
              <div key={sale._id} className={`card flash-card ${status}`}>
                <div className="product-img">
                  <img src={p.images?.[0] || PLACEHOLDER_IMG} alt={p.name} />
                  <span className="tag tag-danger">-{off}%</span>
                </div>
                <div className="product-body">
                  <div className="flash-status">
                    {status === 'live' && <span className="live-dot">LIVE</span>}
                    <span className="muted small">
                      {status === 'upcoming' && `Starts in ${countdown(starts - now)}`}
                      {status === 'live' && `Ends in ${countdown(ends - now)}`}
                      {status === 'ended' && 'Sale ended'}
                    </span>
                  </div>
                  <Link to={`/product/${p.slug}`} className="product-name">{p.name}</Link>
                  <div className="flash-price">
                    <strong>{formatPrice(sale.salePrice)}</strong>
                    <s className="muted">{formatPrice(p.price)}</s>
                  </div>

                  <div className="stock-bar" aria-label={`${soldPct}% sold`}>
                    <div style={{ width: `${soldPct}%` }} />
                  </div>
                  <div className="row small">
                    <span className={soldOut ? 'text-danger' : remaining <= 5 ? 'text-warn' : ''}>
                      {soldOut ? 'Sold out' : `Only ${remaining} of ${sale.quantity} left`}
                    </span>
                    <span className="muted">Max {sale.perUserLimit}/customer</span>
                  </div>

                  <div className="buy-row">
                    {sale.perUserLimit > 1 && (
                      <select
                        className="input qty"
                        value={qty[sale._id] ?? 1}
                        onChange={(e) => setQty({ ...qty, [sale._id]: +e.target.value })}
                        disabled={status !== 'live' || soldOut}
                      >
                        {Array.from({ length: maxQty }, (_, i) => (
                          <option key={i + 1} value={i + 1}>{i + 1}</option>
                        ))}
                      </select>
                    )}
                    <button
                      className="btn btn-primary grow"
                      disabled={status !== 'live' || soldOut || buying === sale._id}
                      onClick={() => buy(sale)}
                    >
                      {buying === sale._id
                        ? 'Grabbing...'
                        : soldOut
                          ? 'Sold out'
                          : status === 'upcoming'
                            ? 'Coming soon'
                            : status === 'ended'
                              ? 'Ended'
                              : 'Buy now'}
                    </button>
                  </div>
                  <Alert>{saleErrors[sale._id]}</Alert>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
