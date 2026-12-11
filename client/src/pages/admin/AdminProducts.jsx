import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { Alert, Loader, Pagination } from '../../components/ui';
import { formatPrice } from '../../utils';

export default function AdminProducts() {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const q = new URLSearchParams({ page, limit: 20, includeInactive: 'true' });
    if (keyword) q.set('keyword', keyword);
    api
      .get(`/products?${q}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(errorMessage(err)));
  }, [page, keyword]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  async function toggleActive(p) {
    if (p.isActive && !window.confirm(`Deactivate "${p.name}"? It will be hidden from the shop.`)) return;
    try {
      if (p.isActive) await api.delete(`/products/${p._id}`);
      else await api.patch(`/products/${p._id}`, { isActive: true });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Products</h1>
        <Link to="/admin/products/new" className="btn btn-primary">+ New product</Link>
      </div>
      <input
        className="input"
        type="search"
        placeholder="Search by name..."
        value={keyword}
        onChange={(e) => {
          setKeyword(e.target.value);
          setPage(1);
        }}
      />
      <Alert>{error}</Alert>
      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr><th>Name</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p._id} className={p.isActive ? '' : 'inactive'}>
                    <td>{p.name}</td>
                    <td>{p.category}</td>
                    <td>{formatPrice(p.price)}</td>
                    <td className={p.stock <= 5 ? 'text-warn' : ''}>{p.stock}</td>
                    <td>{p.isActive ? 'Active' : 'Hidden'}</td>
                    <td className="actions">
                      <Link to={`/admin/products/${p._id}`}>Edit</Link>
                      <button className="link-btn" onClick={() => toggleActive(p)}>
                        {p.isActive ? 'Deactivate' : 'Activate'}
                      </button>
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
