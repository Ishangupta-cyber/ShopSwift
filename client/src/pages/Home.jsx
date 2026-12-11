import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, errorMessage } from '../api/client';
import ProductCard from '../components/ProductCard';
import { Alert, Loader, Pagination } from '../components/ui';
import { CATEGORIES } from '../utils';

const SORT_OPTIONS = [
  ['newest', 'Newest'],
  ['price_asc', 'Price: Low to High'],
  ['price_desc', 'Price: High to Low'],
  ['rating', 'Top Rated'],
];

export default function Home() {
  // filters live in the URL, so results are shareable and survive refresh
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState({ products: [], pagination: { page: 1, pages: 1, total: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(params.get('keyword') || '');

  const query = params.toString();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get(`/products?${query}`)
      .then((res) => !cancelled && (setData(res.data), setError('')))
      .catch((err) => !cancelled && setError(errorMessage(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [query]);

  // debounce the search box
  useEffect(() => {
    const t = setTimeout(() => {
      if (search !== (params.get('keyword') || '')) setFilter('keyword', search);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  }

  const { products, pagination } = data;

  return (
    <div className="container">
      <section className="hero">
        <h1>Deals that move fast.</h1>
        <p className="muted">Grab top products before they sell out.</p>
      </section>

      <div className="filters card">
        <input
          className="input"
          type="search"
          placeholder="Search products..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input"
          value={params.get('category') || ''}
          onChange={(e) => setFilter('category', e.target.value)}
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c[0].toUpperCase() + c.slice(1)}
            </option>
          ))}
        </select>
        <input
          className="input"
          type="number"
          min="0"
          placeholder="Min ₹"
          defaultValue={params.get('minPrice') || ''}
          onBlur={(e) => setFilter('minPrice', e.target.value)}
        />
        <input
          className="input"
          type="number"
          min="0"
          placeholder="Max ₹"
          defaultValue={params.get('maxPrice') || ''}
          onBlur={(e) => setFilter('maxPrice', e.target.value)}
        />
        <select
          className="input"
          value={params.get('sort') || 'newest'}
          onChange={(e) => setFilter('sort', e.target.value)}
        >
          {SORT_OPTIONS.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <Alert>{error}</Alert>
      {loading ? (
        <Loader />
      ) : products.length === 0 ? (
        <p className="empty">No products match your filters.</p>
      ) : (
        <>
          <p className="muted small">{pagination.total} products</p>
          <div className="grid">
            {products.map((p) => (
              <ProductCard key={p._id} product={p} />
            ))}
          </div>
          <Pagination
            page={pagination.page}
            pages={pagination.pages}
            onChange={(p) => setFilter('page', String(p))}
          />
        </>
      )}
    </div>
  );
}
