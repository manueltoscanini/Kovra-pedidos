import React, { useRef, useState } from 'react';
import { api, ErrorText, groups, Header, money, Sheet, useAction, usePoll } from './shared.jsx';

const cartKey = 'entrepista-cart';
export const lastOrderKey = 'entrepista-last-order';

function savedCart() {
  try {
    return JSON.parse(localStorage.getItem(cartKey)) || {};
  } catch {
    return {};
  }
}

export default function Shop({ menu, setMenu }) {
  const [cart, setCart] = useState(savedCart);
  const [filter, setFilter] = useState('Todo');
  const [sheet, setSheet] = useState('');
  const [returnToCart, setReturnToCart] = useState(false);
  const [adult, setAdult] = useState(false);
  const requestId = useRef(null);
  const action = useAction();
  const sectorId = new URLSearchParams(window.location.search).get('sector');
  const sector = menu.sectors.find(item => item.id === sectorId) ?? menu.sectors[0];
  usePoll('/catalog', catalog => setMenu(current => ({ ...current, ...catalog })), () => {}, 3000);
  const products = menu.products;
  const chosen = products.filter(product => cart[product.id] > 0);
  const visible = products.filter(product => filter === 'Todo' || product.category === filter);
  const count = chosen.reduce((sum, product) => sum + cart[product.id], 0);
  const subtotal = chosen.reduce((sum, product) => sum + cart[product.id] * product.price, 0);
  const alcohol = chosen.some(product => product.alcohol);
  const unavailable = chosen.some(product => !product.available);
  const lastOrder = localStorage.getItem(lastOrderKey);

  function quantity(id, value) {
    const next = { ...cart };
    if (value > 0) next[id] = value;
    else delete next[id];
    localStorage.setItem(cartKey, JSON.stringify(next));
    requestId.current = null;
    setCart(next);
  }

  function openAccount(fromCart) {
    setReturnToCart(fromCart);
    setSheet('account');
  }

  function order(event) {
    event.preventDefault();
    action.run(async () => {
      requestId.current ??= crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(18)),
        byte => byte.toString(16).padStart(2, '0')).join('');
      const created = await api('/orders', {
        requestId: requestId.current, adult, sector: sector.id,
        items: chosen.map(product => ({ id: product.id, quantity: cart[product.id] })),
      });
      localStorage.setItem(lastOrderKey, created.token);
      localStorage.removeItem(cartKey);
      if (menu.handy) {
        const payment = await api('/crear-pago', {
          orderToken: created.token,
          items: chosen.map(product => ({
            nombre: product.name,
            cantidad: cart[product.id],
            precio: product.price / 100,
          })),
        });
        window.location.href = payment.paymentUrl;
        return;
      }
      window.location.assign('/pedido/' + created.token);
    });
  }

  return <>
    <Header venue={menu.venue}>
      {lastOrder && <a className="subtle-link" href={'/pedido/' + lastOrder}>Mi pedido</a>}
    </Header>
    <main className="wrap shop">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-content">
          <div className={'bar-status' + (menu.accepting ? '' : ' paused')}>
            <span aria-hidden="true" />{menu.accepting ? 'Barra abierta' : 'Pedidos en pausa'}
          </div>
          <h1 id="hero-title">La carta<span>.</span></h1>
          <p>Pedí desde la pista. Retirá en la barra.</p>
        </div>
      </section>
      {sector.id !== 'general' && <p className="sector-location"><strong>{sector.name}</strong><span>Retiro en {menu.pickup}</span></p>}
      <section className="catalog" aria-label="Bebidas">
        <div className="section-head">
          <h2>¿Qué tomás?</h2>
          <div className="filters" aria-label="Filtrar bebidas">
            {['Todo', ...groups].map(group => <button type="button" key={group} aria-pressed={filter === group}
              onClick={() => setFilter(group)}>{group}</button>)}
          </div>
        </div>
        <div className="drinks">
          {visible.map((product, index) => <article key={product.id} className="drink">
            <img className="drink-image" src={'/drinks/' + product.id + '.webp'} alt="" loading={index < 3 ? 'eager' : 'lazy'} width="540" height="540" />
            <div className="drink-detail">
              <h3>{product.name}</h3>
              <p>{product.description}</p>
              <div className="drink-bottom">
                <strong>{money(product.price)}</strong>
                {product.available ? <button className="add" disabled={!menu.accepting || cart[product.id] >= 12}
                  aria-label={'Agregar ' + product.name} onClick={() => quantity(product.id, (cart[product.id] || 0) + 1)}>
                  {cart[product.id] ? <span>{cart[product.id]}</span> : null}<b aria-hidden="true">+</b>
                </button> : <span className="muted">Agotado</span>}
              </div>
            </div>
          </article>)}
        </div>
      </section>
      <footer className="site-footer">
        <span>Prohibida la venta a menores de 18 años de edad.</span>
        <a href="/marca">Conocé KOVRA</a>
        <a href="/barra">Panel de barra</a>
      </footer>
    </main>
    {count > 0 && <div className="dock">
      <button className="primary cart-button" onClick={() => setSheet('cart')}>
        <span><b>{count}</b> Ver pedido</span><strong>{money(subtotal)}</strong>
      </button>
    </div>}
    {sheet === 'cart' && <Sheet title="Tu pedido" onClose={() => setSheet('')}>
      <form className="stack" onSubmit={order}>
        <ul className="cart-list">
          {chosen.map(product => <li key={product.id}>
            <div><strong>{product.name}</strong><small>{product.available ? money(product.price) : 'Agotado'}</small></div>
            <div className="quantity">
              <button className="icon-button" aria-label={'Quitar ' + product.name} type="button"
                onClick={() => quantity(product.id, cart[product.id] - 1)}>−</button>
              <span>{cart[product.id]}</span>
              <button className="icon-button" aria-label={'Agregar ' + product.name} type="button"
                disabled={!product.available || cart[product.id] >= 12} onClick={() => quantity(product.id, cart[product.id] + 1)}>+</button>
            </div>
          </li>)}
        </ul>
        {chosen.length === 0 && <p className="muted">Tu carrito está vacío.</p>}
        {count > 0 && <>
          <div className="total-row"><strong>Total</strong><strong>{money(subtotal)}</strong></div>
          {alcohol && <label className="check"><input type="checkbox" checked={adult} required onChange={event => setAdult(event.target.checked)} />
            Confirmo que tengo 18 años o más.</label>}
          {!menu.accepting && <p className="muted">La barra pausó los pedidos.</p>}
          {unavailable && <p className="error" role="status">Quitá los productos agotados para seguir.</p>}
          {menu.handy && menu.handyDemo && <aside className="demo-notice" aria-label="Datos de prueba Handy">
            <strong>Modo Demo · Tarjeta de prueba Handy</strong>
            <small>Cabal: <code>5896572099999991</code> · Vto: <code>03/80</code> · CVV: <code>450</code></small>
            <small>Resto de los datos: cualquier valor ficticio.</small>
          </aside>}
          <ErrorText>{action.error}</ErrorText>
          <button className="primary" disabled={action.busy || !menu.accepting || unavailable}>
            {action.busy
              ? <><span className="spinner" aria-hidden="true" />{menu.handy ? 'Generando link de pago…' : 'Guardando pedido…'}</>
              : menu.handy ? 'Pagar con Handy' : 'Continuar al pago'}
          </button>
        </>}
      </form>
    </Sheet>}
  </>;
}
