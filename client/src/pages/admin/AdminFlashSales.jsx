import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { Alert, Loader } from '../../components/ui';
import { formatPrice } from '../../utils';

// datetime-local wants "YYYY-MM-DDTHH:mm" in local time
const toLocalInput = (date) => {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

const fmtDate = (d) =>
  new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const emptyForm = () => ({
  salePrice: '',
  quantity: 50,
  perUserLimit: 1,
  startsAt: toLocalInput(Date.now() + 5 * 60 * 1000),
  endsAt: toLocalInput(Date.now() + 65 * 60 * 1000),
});

export default function AdminFlashSales() {
  const [sales, setSales] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [product, setProduct] = useState(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    api
      .get('/flash-sales?include=all')
      .then((res) => setSales(res.data.sales))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!search.trim() || product?.name === search) return setResults([]);
    const t = setTimeout(() => {
      api
        .get(`/products?keyword=${encodeURIComponent(search)}&limit=6`)
        .then((res) => setResults(res.data.products))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(t);
  }, [search, product]);

  function pick(p) {
    setProduct(p);
    setSearch(p.name);
    setResults([]);
    setForm((f) => ({ ...f, salePrice: Math.round(p.price * 0.5), quantity: Math.min(50, p.stock) }));
  }

  async function create(e) {
    e.preventDefault();
    if (!product) return setError('Pick a product first');
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await api.post('/flash-sales', {
        productId: product._id,
        salePrice: Number(form.salePrice),
        quantity: Number(form.quantity),
        perUserLimit: Number(form.perUserLimit),
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
      });
      setNotice(`Flash sale created for ${product.name}. ${form.quantity} units were reserved from stock.`);
      setProduct(null);
      setSearch('');
      setForm(emptyForm());
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function cancel(sale) {
    if (!window.confirm(`Cancel the flash sale for "${sale.product.name}"? Unsold units go back to stock.`)) return;
    try {
      await api.delete(`/flash-sales/${sale._id}`);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <h1>Flash Sales</h1>

      <form className="card form" onSubmit={create}>
        <h3>New flash sale</h3>
        <label className="picker">
          Product
          <input
            className="input"
            placeholder="Search a product..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setProduct(null);
            }}
          />
          {results.length > 0 && (
            <div className="picker-results card">
              {results.map((p) => (
                <button type="button" key={p._id} onClick={() => pick(p)}>
                  <span>{p.name}</span>
                  <span className="muted small">{formatPrice(p.price)} · {p.stock} in stock</span>
                </button>
              ))}
            </div>
          )}
        </label>
        {product && (
          <p className="muted small">
            Regular price {formatPrice(product.price)} · {product.stock} in stock
          </p>
        )}
        <div className="form-grid">
          <label>
            Sale price (₹)
            <input className="input" type="number" min="1" required value={form.salePrice} onChange={set('salePrice')} />
          </label>
          <label>
            Units for the sale
            <input className="input" type="number" min="1" required value={form.quantity} onChange={set('quantity')} />
          </label>
          <label>
            Max per customer
            <select className="input" value={form.perUserLimit} onChange={set('perUserLimit')}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <span />
          <label>
            Starts
            <input className="input" type="datetime-local" required value={form.startsAt} onChange={set('startsAt')} />
          </label>
          <label>
            Ends
            <input className="input" type="datetime-local" required value={form.endsAt} onChange={set('endsAt')} />
          </label>
        </div>
        <Alert>{error}</Alert>
        <Alert type="success">{notice}</Alert>
        <button className="btn btn-primary" disabled={saving}>
          {saving ? 'Creating...' : 'Create flash sale'}
        </button>
      </form>

      {!sales ? (
        <Loader />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr><th>Product</th><th>Price</th><th>Sold</th><th>Window</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {sales.length === 0 && (
                <tr><td colSpan={6} className="muted center">No flash sales yet</td></tr>
              )}
              {sales.map((s) => {
                const sold = s.remaining === null ? '—' : s.quantity - s.remaining;
                return (
                  <tr key={s._id}>
                    <td>{s.product?.name}</td>
                    <td>
                      {formatPrice(s.salePrice)}{' '}
                      <s className="muted small">{formatPrice(s.product?.price)}</s>
                    </td>
                    <td>
                      {sold} / {s.quantity}
                      {s.settledAt && (
                        <div className="muted small">{s.unsoldReturned ?? 0} returned to stock</div>
                      )}
                    </td>
                    <td className="small">{fmtDate(s.startsAt)} → {fmtDate(s.endsAt)}</td>
                    <td><span className={`status status-flash-${s.status}`}>{s.status}</span></td>
                    <td>
                      {['upcoming', 'live'].includes(s.status) && (
                        <button className="link-btn" onClick={() => cancel(s)}>Cancel</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
