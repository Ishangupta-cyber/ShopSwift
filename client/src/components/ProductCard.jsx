import { Link } from 'react-router';
import { formatPrice, PLACEHOLDER_IMG } from '../utils';

export default function ProductCard({ product }) {
  const outOfStock = product.stock === 0;
  return (
    <Link to={`/product/${product.slug}`} className="card product-card">
      <div className="product-img">
        <img src={product.images[0] || PLACEHOLDER_IMG} alt={product.name} loading="lazy" />
        {outOfStock && <span className="tag tag-danger">Sold out</span>}
        {!outOfStock && product.stock <= 5 && (
          <span className="tag tag-warn">Only {product.stock} left</span>
        )}
      </div>
      <div className="product-body">
        <span className="muted small">{product.brand}</span>
        <h3 className="product-name">{product.name}</h3>
        <div className="product-meta">
          <strong>{formatPrice(product.price)}</strong>
          <span className="rating">★ {product.rating.toFixed(1)}</span>
        </div>
      </div>
    </Link>
  );
}
