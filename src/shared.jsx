import React, { useEffect, useRef, useState } from 'react';

export const groups = ['Tragos', 'Cervezas', 'Sin alcohol', 'Combos'];
export const money = cents => '$ ' + new Intl.NumberFormat('es-UY', {
  minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2,
}).format(cents / 100);
export const orderNumber = id => '#' + String(id).padStart(3, '0');
export const lastOrderKey = 'entrepista-last-order';
const ordersKey = 'entrepista-orders';

export function savedOrders() {
  let list = [];
  try {
    const raw = JSON.parse(localStorage.getItem(ordersKey));
    if (Array.isArray(raw)) list = raw.filter(item => typeof item === 'string' && item);
  } catch {}
  const last = localStorage.getItem(lastOrderKey);
  if (last && !list.includes(last)) list = [last, ...list];
  return list;
}

export function rememberOrder(token) {
  if (!token) return;
  const next = [token, ...savedOrders().filter(item => item !== token)].slice(0, 30);
  localStorage.setItem(ordersKey, JSON.stringify(next));
  localStorage.setItem(lastOrderKey, token);
}

const orderStatusLabel = {
  pending: 'Pendiente de pago',
  rejected: 'Pago rechazado',
  paid: 'Pedido recibido',
  preparing: 'En preparación',
  ready: 'Listo para retirar',
  delivered: 'Entregado',
  review: 'En revisión',
};

export function OrdersSheet({ onClose, currentToken }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let timer;
    async function load() {
      const tokens = savedOrders();
      if (!tokens.length) {
        if (active) setOrders([]);
        return;
      }
      const results = await Promise.allSettled(tokens.map(token => api('/orders/' + token)));
      if (!active) return;
      const loaded = results.filter(r => r.status === 'fulfilled').map(r => r.value);
      setOrders(loaded);
      setError(loaded.length === 0 && results.some(r => r.status === 'rejected' && r.reason?.status !== 404)
        ? 'No pudimos cargar tus pedidos. Probá de nuevo.' : '');
      timer = setTimeout(load, 4000);
    }
    load();
    return () => { active = false; clearTimeout(timer); };
  }, []);

  return <Sheet title="Mis pedidos" onClose={onClose}>
    <div className="stack">
      <ErrorText>{error}</ErrorText>
      {orders === null && <p className="muted">Cargando tus pedidos…</p>}
      {orders?.length === 0 && !error && <p className="muted">Todavía no hiciste pedidos desde este dispositivo.</p>}
      {orders && orders.length > 0 && <div className="orders-list">
        {orders.map(order => <a key={order.token} href={'/pedido/' + order.token}
          className={'order-card-link' + (order.token === currentToken ? ' current' : '')}
          onClick={order.token === currentToken ? event => { event.preventDefault(); onClose(); } : undefined}>
          <div className="total-row">
            <strong>Pedido {orderNumber(order.id)}</strong>
            <span className={'order-status-pill ' + order.status}>
              {orderStatusLabel[order.status] || order.status}
            </span>
          </div>
          {order.code && <div className="order-card-code">Código de retiro: <strong>{order.code}</strong></div>}
          <small>{order.items.map(item => `${item.quantity} × ${item.name}`).join(', ')}</small>
          <div className="total-row">
            <small>{order.status === 'delivered' ? 'Finalizado' : 'Ver seguimiento →'}</small>
            <strong>{money(order.total)}</strong>
          </div>
        </a>)}
      </div>}
    </div>
  </Sheet>;
}

export async function api(path, body) {
  const response = await fetch('/api' + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  async function run(callback) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await callback();
    } catch (failure) {
      setError(failure.message === 'Failed to fetch' ? 'Se perdió la conexión. Probá de nuevo.' : failure.message);
    } finally {
      setBusy(false);
      running.current = false;
    }
  }
  return { busy, error, run, setError };
}

export function usePoll(path, onValue, onError, delay = 2600) {
  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    let timer;
    async function refresh() {
      try {
        const result = await api(path);
        if (active) onValue(result);
      } catch (error) {
        if (active) onError(error);
      } finally {
        if (active) timer = setTimeout(refresh, delay);
      }
    }
    refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [path, delay]);
}

export function ErrorText({ children }) {
  return children ? <p className="error" role="alert">{children}</p> : null;
}

export function Header({ venue, children, home = '/' }) {
  return <header className="site-head">
    <div className="wrap head-inner">
      <a className="brand" href={home} aria-label={home === '/' ? venue + ', volver a la carta' : venue}>
        {venue === 'KOVRA' ? <img className="brand-mark" src="/kovra-mark.svg" width="499" height="90" alt="" /> : <span>{venue}</span>}
      </a>
      <nav aria-label="Navegación">{children}</nav>
    </div>
  </header>;
}

export function Sheet({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; dialog.close(); };
  }, []);
  return <dialog ref={ref} className="sheet" aria-labelledby="sheet-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="sheet-body">
      <div className="sheet-head">
        <h2 id="sheet-title">{title}</h2>
        <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}>×</button>
      </div>
      {children}
    </div>
  </dialog>;
}
