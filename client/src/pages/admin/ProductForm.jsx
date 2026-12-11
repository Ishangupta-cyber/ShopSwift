import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { Alert, Loader } from '../../components/ui';
import { CATEGORIES } from '../../utils';

const EMPTY = {
  name: '',
  description: '',
  price: '',
  category: CATEGORIES[0],
  brand: '',
  stock: '',
  images: '',
};

export default function ProductForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState(isEdit ? null : EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isEdit) return;
    api
      .get(`/products/${id}`)
      .then(({ data: { product: p } }) =>
        setForm({
          name: p.name,
          description: p.description,
          price: p.price,
          category: p.category,
          brand: p.brand,
          stock: p.stock,
          images: p.images.join('\n'),
        })
      )
      .catch((err) => setError(errorMessage(err)));
  }, [id, isEdit]);

  if (!form) return error ? <Alert>{error}</Alert> : <Loader />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const payload = {
      ...form,
      price: Number(form.price),
      stock: Number(form.stock),
      brand: form.brand || undefined,
      images: form.images.split('\n').map((s) => s.trim()).filter(Boolean),
    };
    try {
      if (isEdit) await api.patch(`/products/${id}`, payload);
      else await api.post('/products', payload);
      navigate('/admin/products');
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <>
      <Link to="/admin/products" className="back-link">← Back to products</Link>
      <h1>{isEdit ? 'Edit product' : 'New product'}</h1>
      <form className="card form" onSubmit={handleSubmit}>
        <div className="form-grid">
          <label className="span-2">
            Name
            <input className="input" required minLength={2} value={form.name} onChange={set('name')} />
          </label>
          <label>
            Price (₹)
            <input className="input" type="number" min="0" step="0.01" required value={form.price} onChange={set('price')} />
          </label>
          <label>
            Stock
            <input className="input" type="number" min="0" step="1" required value={form.stock} onChange={set('stock')} />
          </label>
          <label>
            Category
            <select className="input" value={form.category} onChange={set('category')}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>
            Brand
            <input className="input" value={form.brand} onChange={set('brand')} />
          </label>
          <label className="span-2">
            Description
            <textarea className="input" rows={4} required minLength={10} value={form.description} onChange={set('description')} />
          </label>
          <label className="span-2">
            Image URLs (one per line)
            <textarea className="input" rows={3} value={form.images} onChange={set('images')} placeholder="https://..." />
          </label>
        </div>
        <Alert>{error}</Alert>
        <button className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Create product'}
        </button>
      </form>
    </>
  );
}
