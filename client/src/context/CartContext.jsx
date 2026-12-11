import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';

const EMPTY = { items: [], totalItems: 0, totalPrice: 0 };
const CartContext = createContext(null);

export function CartProvider({ children }) {
  const { user } = useAuth();
  const [cart, setCart] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (request) => {
    setBusy(true);
    try {
      const { data } = await request();
      setCart(data.cart);
      return data.cart;
    } finally {
      setBusy(false);
    }
  }, []);

  const refresh = useCallback(() => run(() => api.get('/cart')), [run]);

  useEffect(() => {
    if (user) refresh().catch(() => setCart(EMPTY));
    else setCart(EMPTY);
  }, [user, refresh]);

  const value = useMemo(
    () => ({
      cart,
      busy,
      refresh,
      add: (productId, quantity = 1) => run(() => api.post('/cart/items', { productId, quantity })),
      update: (productId, quantity) =>
        run(() => api.patch(`/cart/items/${productId}`, { quantity })),
      remove: (productId) => run(() => api.delete(`/cart/items/${productId}`)),
      reset: () => setCart(EMPTY),
    }),
    [cart, busy, refresh, run]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);
