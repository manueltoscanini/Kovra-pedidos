import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';
import { HANDY_TEST_BASE_URL, HANDY_TEST_SECRET_KEY, taxedAmount } from '../server/handy.mjs';

test('taxedAmount matches Handy v2.0 IVA 22% calculation', () => {
  assert.equal(taxedAmount(700), 573.77);
  assert.equal(taxedAmount(350), 286.89);
});

test('Handy checkout (/crear-pago) and webhook (/webhook-handy) end-to-end', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kovra-handy-'));
  let capturedRequest = null;

  const mockFetch = async (url, options) => {
    capturedRequest = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ url: 'https://pago.arriba.uy?sessionId=test-123' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const app = await createApp({
    dbPath: join(dir, 'test.sqlite'),
    env: { DEMO: '1', PUBLIC_URL: 'http://localhost:3000', VENUE_NAME: 'Bar Demo Kovra' },
    provider: mockFetch,
  });

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Create order in Kovra
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        requestId: randomUUID(),
        adult: true,
        items: [{ id: 'fernet', quantity: 2 }],
      }),
    });
    assert.equal(orderRes.status, 201);
    const order = await orderRes.json();

    // 2. Create Handy payment via /crear-pago
    const payRes = await fetch(`${baseUrl}/crear-pago`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({ orderToken: order.token }),
    });
    assert.equal(payRes.status, 200);
    const payment = await payRes.json();
    assert.equal(payment.paymentUrl, 'https://pago.arriba.uy?sessionId=test-123');
    assert.ok(payment.transactionExternalId);

    // Verify exact Handy v2.0 request shape
    assert.equal(capturedRequest.url, `${HANDY_TEST_BASE_URL}/payments`);
    assert.equal(capturedRequest.options.headers['merchant-secret-key'], HANDY_TEST_SECRET_KEY);
    assert.equal(capturedRequest.body.Cart.Currency, 858);
    assert.equal(capturedRequest.body.Cart.TransactionExternalId, payment.transactionExternalId);
    assert.equal(capturedRequest.body.ResponseType, 'Json');
    assert.equal(capturedRequest.body.Client.CommerceName, 'Bar Demo Kovra');
    assert.equal(capturedRequest.body.CallbackURL, 'http://localhost:3000/webhook-handy');

    // 3. Simulate Handy webhook Status === 1 (Pago exitoso)
    const hookRes = await fetch(`${baseUrl}/webhook-handy`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        TransactionExternalId: payment.transactionExternalId,
        PurchaseData: { Status: 1, TotalAmount: capturedRequest.body.Cart.TotalAmount },
        InstrumentData: { IssuerName: 'Cabal' },
      }),
    });
    assert.equal(hookRes.status, 200);
    assert.deepEqual(await hookRes.json(), { received: true });

    // 4. Verify order transitioned to paid
    const updatedRes = await fetch(`${baseUrl}/api/orders/${order.token}`);
    const updated = await updatedRes.json();
    assert.equal(updated.status, 'paid');
    assert.equal(updated.provider, 'handy');
  } finally {
    server.close();
    await app.locals.store.close?.();
    rmSync(dir, { recursive: true, force: true });
  }
});
