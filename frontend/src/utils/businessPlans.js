export function planName(plan, t) {
  if (plan?.id === 'basic') return t('Gói cơ bản', 'Basic plan');
  if (plan?.id === 'advanced') return t('Gói nâng cao', 'Advanced plan');
  return '—';
}

export function planPrice(plan, t) {
  if (!plan) return '—';
  return plan.priceVnd === 0 ? t('Miễn phí', 'Free') : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(plan.priceVnd);
}
