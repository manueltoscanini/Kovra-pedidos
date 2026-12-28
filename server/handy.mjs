import { randomUUID } from 'node:crypto';

export const HANDY_TEST_BASE_URL = 'https://api.payments.arriba.uy/api/v2';
export const HANDY_PROD_BASE_URL = 'https://api.payments.handy.uy/api/v2';
export const HANDY_TEST_SECRET_KEY = 'c80c2dca-ee4f-4cec-ace0-850747a5dcfa';
export const HANDY_CURRENCY_UYU = 858;

export function taxedAmount(amountWithIva) {
  return Number((amountWithIva / 1.22).toFixed(2));
}

/**
 * Resolves Handy configuration from environment variables with optional per-tenant overrides
 * (multi-tenant ready: each bar can supply its own merchantSecretKey, commerceName, and linkImageUrl).
 */
export function getHandyConfig(env = process.env, { demo = true, base, venue, tenant } = {}) {
  const demoMode = env.HANDY_DEMO !== undefined ? env.HANDY_DEMO !== '0' : demo;
  const baseUrl = (env.HANDY_BASE_URL || (demoMode ? HANDY_TEST_BASE_URL : HANDY_PROD_BASE_URL)).replace(/\/+$/, '');
  const secretKey = tenant?.merchantSecretKey || env.HANDY_MERCHANT_SECRET_KEY || (demoMode ? HANDY_TEST_SECRET_KEY : '');
  const commerceName = tenant?.commerceName || env.HANDY_COMMERCE_NAME || venue || 'Bar Demo Kovra';
  const defaultLogo = base && !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
    ? new URL('/logo.png', base).href
    : 'https://kovra.uy/logo.png';
  const linkImageUrl = tenant?.linkImageUrl || env.HANDY_LINK_IMAGE_URL || defaultLogo;
  return {
    demoMode,
    baseUrl,
    secretKey,
    commerceName,
    linkImageUrl,
    enabled: Boolean(secretKey),
  };
}

export function buildHandyPayload({
  items,
  totalAmount,
  invoiceNumber,
  transactionExternalId = randomUUID(),
  siteUrl,
  callbackUrl,
  commerceName,
  linkImageUrl,
}) {
  const products = items.map(item => {
    const unitAmount = Number(Number(item.amount).toFixed(2));
    return {
      Name: item.name,
      Quantity: item.quantity,
      Amount: unitAmount,
      TaxedAmount: taxedAmount(unitAmount),
    };
  });
  const total = Number(Number(totalAmount).toFixed(2));
  return {
    transactionExternalId,
    body: {
      Cart: {
        Currency: HANDY_CURRENCY_UYU,
        TotalAmount: total,
        TaxedAmount: taxedAmount(total),
        Products: products,
        InvoiceNumber: invoiceNumber,
        LinkImageUrl: linkImageUrl,
        TransactionExternalId: transactionExternalId,
      },
      Client: {
        CommerceName: commerceName,
        SiteUrl: siteUrl,
      },
      CallbackURL: callbackUrl,
      ResponseType: 'Json',
    },
  };
}

export async function createHandyPayment(fetcher, config, payload) {
  if (!config.secretKey) throw new Error('Handy no está configurado.');
  const response = await fetcher(`${config.baseUrl}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'merchant-secret-key': config.secretKey,
    },
    body: JSON.stringify(payload.body),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Handy HTTP ${response.status}${detail ? ': ' + detail.slice(0, 160) : ''}`);
  }
  const result = await response.json();
  const url = result?.url || result?.Url;
  if (!url || !/^https:\/\//i.test(url)) {
    throw new Error('Handy no devolvió una URL de pago válida.');
  }
  return { url, transactionExternalId: payload.transactionExternalId };
}
