import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';

// one shared connection, same origin (Vite proxies /socket.io to the API in dev)
export const socket = io({ autoConnect: false, transports: ['websocket', 'polling'] });

/**
 * Live { remaining, version } per flash sale.
 * Updates can arrive out of order (concurrent purchases, several API instances),
 * so an update is applied only if its version is newer than the one we have.
 */
export function useFlashStock(sales) {
  const [stock, setStock] = useState({});
  const ids = sales.map((s) => s._id).join(',');

  // seed from the REST response
  useEffect(() => {
    setStock((prev) => {
      const next = { ...prev };
      for (const s of sales) {
        if (s.remaining === null || s.remaining === undefined) continue;
        if (!next[s._id] || s.version > next[s._id].version) {
          next[s._id] = { remaining: s.remaining, version: s.version };
        }
      }
      return next;
    });
  }, [ids]);

  useEffect(() => {
    if (!ids) return undefined;
    const list = ids.split(',');
    const onStock = ({ saleId, remaining, version }) =>
      setStock((prev) =>
        prev[saleId] && prev[saleId].version >= version
          ? prev // stale update: ignore
          : { ...prev, [saleId]: { remaining, version } }
      );
    const watch = () => socket.emit('flash:watch', list);

    socket.on('flash:stock', onStock);
    socket.on('connect', watch); // re-join rooms after a reconnect
    if (socket.connected) watch();
    else socket.connect();

    return () => {
      socket.emit('flash:unwatch', list);
      socket.off('flash:stock', onStock);
      socket.off('connect', watch);
    };
  }, [ids]);

  return stock;
}

/** Current time on the server's clock (offset measured from an API response). */
export function useServerNow(serverTime) {
  const [offset] = useState(() => (serverTime ? serverTime - Date.now() : 0));
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);
  return now;
}
