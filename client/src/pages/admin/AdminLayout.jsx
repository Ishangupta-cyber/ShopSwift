import { NavLink, Outlet } from 'react-router';

export default function AdminLayout() {
  return (
    <div className="container admin">
      <aside className="admin-nav card">
        <h3>Admin</h3>
        <NavLink to="/admin" end>Dashboard</NavLink>
        <NavLink to="/admin/products">Products</NavLink>
        <NavLink to="/admin/orders">Orders</NavLink>
        <NavLink to="/admin/flash-sales">Flash Sales</NavLink>
        <NavLink to="/admin/users">Users</NavLink>
      </aside>
      <section className="admin-main">
        <Outlet />
      </section>
    </div>
  );
}
