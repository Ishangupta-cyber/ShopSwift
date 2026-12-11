import { Link, Route, Routes } from 'react-router';
import DemoBanner from './components/DemoBanner';
import Navbar from './components/Navbar';
import { RequireAuth } from './components/ui';
import Auth from './pages/Auth';
import Cart from './pages/Cart';
import Checkout from './pages/Checkout';
import FlashSales from './pages/FlashSales';
import Home from './pages/Home';
import OrderDetail from './pages/OrderDetail';
import Orders from './pages/Orders';
import ProductDetail from './pages/ProductDetail';
import AdminFlashSales from './pages/admin/AdminFlashSales';
import AdminLayout from './pages/admin/AdminLayout';
import AdminOrders from './pages/admin/AdminOrders';
import AdminProducts from './pages/admin/AdminProducts';
import AdminUsers from './pages/admin/AdminUsers';
import Dashboard from './pages/admin/Dashboard';
import ProductForm from './pages/admin/ProductForm';

function NotFound() {
  return (
    <div className="container empty">
      <h1>404</h1>
      <p className="muted">This page doesn't exist.</p>
      <Link to="/" className="btn btn-primary">Back to shop</Link>
    </div>
  );
}

export default function App() {
  return (
    <>
      <Navbar />
      <DemoBanner />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/product/:slug" element={<ProductDetail />} />
          <Route path="/flash-sales" element={<FlashSales />} />
          <Route path="/login" element={<Auth mode="login" />} />
          <Route path="/register" element={<Auth mode="register" />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<RequireAuth><Checkout /></RequireAuth>} />
          <Route path="/orders" element={<RequireAuth><Orders /></RequireAuth>} />
          <Route path="/orders/:id" element={<RequireAuth><OrderDetail /></RequireAuth>} />

          <Route path="/admin" element={<RequireAuth admin><AdminLayout /></RequireAuth>}>
            <Route index element={<Dashboard />} />
            <Route path="products" element={<AdminProducts />} />
            <Route path="products/new" element={<ProductForm />} />
            <Route path="products/:id" element={<ProductForm />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="flash-sales" element={<AdminFlashSales />} />
            <Route path="users" element={<AdminUsers />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="footer muted small">© {new Date().getFullYear()} ShopSwift</footer>
    </>
  );
}
