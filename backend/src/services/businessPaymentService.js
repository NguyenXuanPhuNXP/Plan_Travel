import { randomInt } from 'node:crypto';
import { PayOS } from '@payos/node';
import prisma from '../config/db.js';
import { approvedRolePlan, businessPlanView } from './businessService.js';

const plan = businessPlanView('advanced');
const openStatuses = ['pending', 'review'];
const fail = (status, message) => { throw { status, message }; };
const unavailable = () => fail(503, 'Thanh toán payOS tạm thời chưa khả dụng.');
const providerError = () => fail(502, 'Chưa đối soát được với payOS. Vui lòng thử lại.');

function credentials() {
  return {
    clientId: process.env.PAYOS_CLIENT_ID?.trim(),
    apiKey: process.env.PAYOS_API_KEY?.trim(),
    checksumKey: process.env.PAYOS_CHECKSUM_KEY?.trim()
  };
}

function frontendUrl() {
  const origin = process.env.PAYOS_FRONTEND_URL?.trim() || process.env.FRONTEND_URL?.split(',')[0].trim() || 'http://localhost:5173';
  if (!URL.canParse(origin)) return null;
  const url = new URL(origin);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
  return new URL('/profile?business-role=1', url);
}

export function paymentEnabled() {
  return Boolean(Object.values(credentials()).every(Boolean) && frontendUrl());
}

function provider() {
  const config = credentials();
  if (!Object.values(config).every(Boolean)) unavailable();
  return new PayOS({ ...config, timeout: 4000, maxRetries: 0, logLevel: 'off' });
}

export function paymentView(row) {
  return {
    orderCode: String(row.order_code), plan: businessPlanView(row.plan), amountVnd: row.amount_vnd,
    receivedVnd: row.received_vnd, status: row.status, createdAt: row.created_at, paidAt: row.paid_at
  };
}

export function findOpenPayment(db, userId) {
  return db.business_payments.findFirst({ where: { user_id: userId, status: { in: openStatuses } }, orderBy: { created_at: 'desc' } });
}

async function reservePayment(userId) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const user = await tx.users.findUnique({ where: { id: userId }, select: { role: true, is_active: true, business_role_request: true } });
    if (!user?.is_active || !['user', 'business'].includes(user.role)) fail(403, 'Tài khoản không thể mua gói Business.');
    if (user.business_role_request?.status === 'revoked') fail(403, 'Quyền Business đã bị gỡ. Hãy liên hệ Admin để được cấp lại.');
    if (user.role === 'business' && approvedRolePlan(user.business_role_request).id === plan.id) fail(409, 'Gói Nâng cao đã được kích hoạt.');
    return await findOpenPayment(tx, userId) ?? tx.business_payments.create({
      data: { user_id: userId, order_code: BigInt(randomInt(100_000_000_000, 999_999_999_999)), plan: plan.id, amount_vnd: plan.priceVnd }
    });
  });
}

async function reconcile(payment, link, checkoutUrl) {
  if (link.orderCode !== Number(payment.order_code) || link.amount !== payment.amount_vnd ||
      typeof link.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(link.id) ||
      !Number.isInteger(link.amountPaid) || link.amountPaid < 0 || link.amountPaid > 2_147_483_647) providerError();

  return prisma.$transaction(async tx => {
    if (payment.user_id) await tx.$queryRaw`SELECT id FROM users WHERE id = ${payment.user_id} FOR UPDATE`;
    await tx.$queryRaw`SELECT order_code FROM business_payments WHERE order_code = ${payment.order_code} FOR UPDATE`;
    const current = await tx.business_payments.findUnique({ where: { order_code: payment.order_code } });
    if (current.payment_link_id && current.payment_link_id !== link.id) providerError();
    if (current.status === 'paid' || link.amountPaid < current.received_vnd) return current;

    let status = current.status;
    if (link.status === 'PAID' && link.amountPaid === current.amount_vnd) {
      const user = current.user_id && await tx.users.findUnique({ where: { id: current.user_id }, select: { role: true, is_active: true, business_role_request: true } });
      if (user?.is_active && ['user', 'business'].includes(user.role) && user.business_role_request?.status !== 'revoked' &&
          (user.role === 'user' || approvedRolePlan(user.business_role_request).id !== current.plan)) {
        await tx.users.update({ where: { id: current.user_id }, data: { role: 'business' } });
        await tx.business_role_requests.upsert({
          where: { user_id: current.user_id },
          create: { user_id: current.user_id, plan: current.plan, status: 'approved' },
          update: { plan: current.plan, status: 'approved', reason: null }
        });
        await tx.user_notifications.create({ data: { user_id: current.user_id, type: 'business_role',
          title: 'Đã kích hoạt gói Business Nâng cao', message: 'payOS đã xác nhận thanh toán cho gói Nâng cao.' } });
        status = 'paid';
      } else {
        status = 'review';
      }
    } else if (link.amountPaid > 0 || ['PAID', 'UNDERPAID'].includes(link.status)) {
      status = 'review';
    } else if (openStatuses.includes(current.status) && ['CANCELLED', 'EXPIRED', 'FAILED'].includes(link.status)) {
      status = link.status === 'EXPIRED' ? 'expired' : 'cancelled';
    }

    return tx.business_payments.update({ where: { order_code: current.order_code }, data: {
      status, received_vnd: link.amountPaid, payment_link_id: link.id,
      ...(checkoutUrl && { checkout_url: checkoutUrl }),
      ...(status === 'paid' && { paid_at: new Date() })
    } });
  });
}

async function getPaymentLink(client, orderCode) {
  try {
    return await client.paymentRequests.get(Number(orderCode));
  } catch {
    providerError();
  }
}

export async function startBusinessPayment(userId) {
  if (!paymentEnabled()) unavailable();
  const client = provider();
  let payment = await reservePayment(userId);
  if (payment.payment_link_id) {
    payment = await reconcile(payment, await getPaymentLink(client, payment.order_code));
  } else {
    const redirect = frontendUrl();
    redirect.searchParams.set('payosOrder', String(payment.order_code));
    let created;
    try {
      created = await client.paymentRequests.create({
        orderCode: Number(payment.order_code), amount: payment.amount_vnd, description: `P${payment.order_code.toString(36).toUpperCase()}`,
        items: [{ name: 'Business Nâng cao', quantity: 1, price: payment.amount_vnd }],
        returnUrl: redirect.href, cancelUrl: redirect.href, expiredAt: Math.floor(Date.now() / 1000) + 1800
      });
    } catch {
      // A timeout or duplicate order code can mean payOS already created this link.
      payment = await reconcile(payment, await getPaymentLink(client, payment.order_code));
    }
    if (created?.status === 'PENDING') {
      if (created.currency !== 'VND' || !URL.canParse(created.checkoutUrl)) providerError();
      const url = new URL(created.checkoutUrl);
      if (url.origin !== 'https://pay.payos.vn' || url.username || url.password) providerError();
      payment = await reconcile(payment, { ...created, id: created.paymentLinkId, amountPaid: 0 }, url.href);
    } else if (created) {
      payment = await reconcile(payment, await getPaymentLink(client, payment.order_code));
    }
  }

  // The lookup API returns a link ID, including after recovery from a timed-out create.
  const checkoutUrl = payment.status === 'pending'
    ? payment.checkout_url || `https://pay.payos.vn/web/${payment.payment_link_id}` : null;
  return { ...paymentView(payment), checkoutUrl };
}

export async function syncBusinessPayment(userId, orderCode) {
  const payment = await prisma.business_payments.findFirst({ where: { order_code: orderCode, user_id: userId } });
  if (!payment) fail(404, 'Không tìm thấy giao dịch Business.');
  if (!openStatuses.includes(payment.status) || !payment.payment_link_id) return paymentView(payment);
  return paymentView(await reconcile(payment, await getPaymentLink(provider(), orderCode)));
}

export async function receivePayosWebhook(body) {
  const client = provider();
  let data;
  try {
    data = await client.webhooks.verify(body);
  } catch {
    fail(400, 'Chữ ký webhook payOS không hợp lệ.');
  }
  if (data.code !== '00' || data.currency !== 'VND' || data.orderCode <= 0 || data.amount <= 0) return;
  const payment = await prisma.business_payments.findUnique({ where: { order_code: BigInt(data.orderCode) } });
  if (!payment || payment.status === 'paid') return;
  const link = await getPaymentLink(client, payment.order_code);
  if (data.paymentLinkId !== link.id || link.amountPaid < data.amount ||
      (link.amountPaid === payment.amount_vnd && ['PENDING', 'PROCESSING'].includes(link.status))) providerError();
  await reconcile(payment, link);
}
