import { Link, NavLink, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export default function Navbar() {
  const { user, isAdmin, logout } = useAuth();
  const { cart } = useCart();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <Link to="/" className="brand">
          <span className="brand-mark">⚡</span> ShopSwift
        </Link>
        <nav className="nav-links">
          <NavLink to="/" end>
            Shop
          </NavLink>
          <NavLink to="/flash-sales" className="flash-link">⚡ Flash Sales</NavLink>
          {user && <NavLink to="/orders">My Orders</NavLink>}
          {isAdmin && <NavLink to="/admin">Admin</NavLink>}
          <NavLink to="/cart" className="cart-link">
            Cart {cart.totalItems > 0 && <span className="badge">{cart.totalItems}</span>}
          </NavLink>
          {user ? (
            <>
              <span className="muted hide-sm">Hi, {user.name.split(' ')[0]}</span>
              <button className="btn btn-ghost" onClick={handleLogout}>
                Logout
              </button>
            </>
          ) : (
            <Link to="/login" className="btn btn-primary btn-sm">
              Login
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
