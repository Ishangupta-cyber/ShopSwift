import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, errorMessage } from '../api/client';
import { Alert, Loader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { formatPrice, PLACEHOLDER_IMG } from '../utils';

export default function ProductDetail() {
  const { slug } = useParams();
  const { user } = useAuth();
  const { add, busy } = useCart();
  const navigate = useNavigate();
  const [product, setProduct] = useState(null);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);

  useEffect(() => {
    setProduct(null);
    api
      .get(`/products/${slug}`)
      .then((res) => setProduct(res.data.product))
      .catch((err) => setError(errorMessage(err)));
  }, [slug]);

  async function handleAdd() {
    if (!user) return navigate('/login', { state: { from: `/product/${slug}` } });
    setError('');
    try {
      await add(product._id, qty);
      setAdded(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (error && !product) return <div className="container"><Alert>{error}</Alert></div>;
  if (!product) return <Loader />;

  const maxQty = Math.min(product.stock, 10);

  return (
    <div className="container">
      <Link to="/" className="back-link">← Back to shop</Link>
      <div className="detail">
        <img
          className="detail-img card"
          src={product.images[0] || PLACEHOLDER_IMG}
          alt={product.name}
        />
        <div className="detail-info">
          <span className="muted">{product.brand} · {product.category}</span>
          <h1>{product.name}</h1>
          <p className="rating">
            ★ {product.rating.toFixed(1)} <span className="muted">({product.numReviews} reviews)</span>
          </p>
          <p className="price-lg">{formatPrice(product.price)}</p>
          <p>{product.description}</p>

          {product.stock > 0 ? (
            <>
              <p className={product.stock <= 5 ? 'text-warn' : 'text-ok'}>
                {product.stock <= 5 ? `Hurry! Only ${product.stock} left` : 'In stock'}
              </p>
              <div className="buy-row">
                <select className="input qty" value={qty} onChange={(e) => setQty(+e.target.value)}>
                  {Array.from({ length: maxQty }, (_, i) => (
                    <option key={i + 1} value={i + 1}>{i + 1}</option>
                  ))}
                </select>
                <button className="btn btn-primary" onClick={handleAdd} disabled={busy}>
                  Add to cart
                </button>
              </div>
            </>
          ) : (
            <p className="text-danger">Sold out</p>
          )}

          <Alert>{error}</Alert>
          {added && (
            <Alert type="success">
              Added to cart. <Link to="/cart">Go to cart →</Link>
            </Alert>
          )}
        </div>
      </div>
    </div>
  );
}
