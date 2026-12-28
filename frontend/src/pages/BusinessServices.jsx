import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Check, Package } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import api from '../services/apiClient';
import { toast } from '../services/toast';
import './BusinessServices.css';
import { planName, planPrice } from '../utils/businessPlans';

export function ApplicationStatus({ status }) {
  const { t } = usePreferences();
  const labels = {
    draft: t('Bản nháp', 'Draft'),
    checked: t('Đã đối chiếu', 'Verified details'),
    pending: t('Chờ duyệt', 'Pending approval'),
    under_review: t('Đang xét duyệt', 'Under review'),
    needs_info: t('Cần bổ sung', 'More information needed'),
    verification_required: t('Cần xác minh', 'Verification required'),
    verification_in_progress: t('Đang xác minh', 'Verification in progress'),
    verification_submitted: t('Đang duyệt xác minh', 'Verification under review'),
    approved: t('Đã duyệt', 'Approved'),
    rejected: t('Đã từ chối', 'Rejected'),
    cancelled: t('Đã hủy', 'Cancelled'),
    revoked: t('Đã gỡ quyền', 'Role removed'),
    suspended: t('Đã đình chỉ', 'Suspended')
  };
  return <span className={`service-status service-status--${status}`}>{labels[status] ?? status}</span>;
}

function ActivityStatus({ active }) {
  const { t } = usePreferences();
  return <span className={`service-status service-status--${active ? 'approved' : 'suspended'}`}>
    {active ? t('Đang hoạt động', 'Active') : t('Tạm ngừng', 'Inactive')}
  </span>;
}

function PaymentRecords({ payments, checking, onSync }) {
  const { t } = usePreferences();
  const labels = {
    pending: t('Chờ thanh toán', 'Awaiting payment'), paid: t('Đã thanh toán', 'Paid'),
    cancelled: t('Đã hủy', 'Cancelled'), expired: t('Đã hết hạn', 'Expired'),
    review: t('Cần đối soát', 'Needs reconciliation')
  };
  const statuses = { pending: 'pending', paid: 'approved', cancelled: 'cancelled', expired: 'cancelled', review: 'pending' };
  const amounts = new Intl.NumberFormat(t('vi-VN', 'en-GB'), { style: 'currency', currency: 'VND' });
  if (!payments.length) return <p className="service-note">{t('Chưa có giao dịch trực tuyến.', 'No online transactions yet.')}</p>;
  return payments.map(payment => <article className="service-record" key={payment.orderCode}>
    <div>
      <strong>{planName(payment.plan, t)} · {amounts.format(payment.amountVnd)}</strong>
      <small>payOS #{payment.orderCode} · {new Date(payment.paidAt || payment.createdAt).toLocaleString(t('vi-VN', 'en-GB'))}</small>
      {payment.name && <small>{payment.name} · {payment.email}</small>}
      {payment.status === 'review' && <small>{t('Đã nhận', 'Received')} {amounts.format(payment.receivedVnd)}</small>}
    </div>
    {payment.roleRevoked && payment.status === 'pending'
      ? <span className="service-status service-status--cancelled">{t('Đã ngừng sử dụng', 'Checkout withdrawn')}</span>
      : <span className={`service-status service-status--${statuses[payment.status]}`}>{labels[payment.status]}</span>}
    {onSync && ['pending', 'review'].includes(payment.status) && <button type="button" disabled={checking} onClick={() => onSync(payment.orderCode)}>
      {t('Kiểm tra giao dịch', 'Check payment')}
    </button>}
  </article>);
}

export function BusinessProfileServices({ hasBusinessRole, paymentOrder }) {
  const { t } = usePreferences();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (busy) return;
    let active = true;
    const load = () => {
      api.get('/business/role').then(response => {
        if (active) {
          setData(response.data);
          setLoadError('');
          if (response.data.canRegister !== hasBusinessRole) window.dispatchEvent(new Event('auth:refresh-user'));
        }
      }).catch(() => { if (active) setLoadError(t('Không tải được gói quyền Business.', 'Could not load Business role plans.')); });
    };
    load();
    const timer = window.setInterval(load, 30_000);
    window.addEventListener('focus', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [attempt, busy, hasBusinessRole, t]);

  useEffect(() => {
    if (!/^\d{12}$/.test(paymentOrder ?? '')) return;
    const controller = new AbortController();
    let timer;
    let checks = 0;
    async function check() {
      try {
        const { data: payment } = await api.post(`/business/payments/${paymentOrder}/sync`, {}, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setAttempt(value => value + 1);
        if (payment.status !== 'pending') return;
      } catch (error) {
        if (controller.signal.aborted || [400, 403, 404].includes(error.response?.status)) return;
      }
      checks += 1;
      if (checks < 5) timer = window.setTimeout(check, 5_000);
    }
    void check();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [paymentOrder]);

  async function checkout() {
    setBusy(true);
    try {
      const { data: payment } = await api.post('/business/payments');
      if (payment.checkoutUrl) window.location.assign(payment.checkoutUrl);
    } catch (error) {
      toast.error(error.response?.data?.message || t('Không mở được trang thanh toán payOS.', 'Could not open payOS checkout.'));
    } finally {
      setBusy(false);
      setAttempt(value => value + 1);
    }
  }

  async function syncPayment(orderCode) {
    setChecking(true);
    try {
      await api.post(`/business/payments/${orderCode}/sync`);
    } catch (error) {
      toast.error(error.response?.data?.message || t('Chưa kiểm tra được giao dịch.', 'Could not check payment.'));
    } finally {
      setChecking(false);
      setAttempt(value => value + 1);
    }
  }

  async function updateRequest(path, body, fallbackError) {
    setBusy(true);
    try {
      const { data: request } = await api.post(path, body);
      setData(current => ({ ...current, request }));
      toast.success(request.status === 'cancelled' ? t('Đã hủy yêu cầu cấp vai trò.', 'Role request cancelled.') : t('Đã gửi yêu cầu cấp vai trò.', 'Role request submitted.'));
    } catch (error) {
      toast.error(error.response?.data?.message || fallbackError);
    } finally {
      setBusy(false);
    }
  }
  const roleRevoked = data?.request?.status === 'revoked';
  return <div className="service-panel service-panel-dialog">
    {loadError && <div role="alert" className="service-feedback">
      <span>{loadError}</span>
      <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Thử lại', 'Retry')}</button>
    </div>}
    {!data && !loadError && <p role="status">{t('Đang tải dịch vụ…', 'Loading services…')}</p>}
    {data && <div className="service-plan-grid">
      {data.plans.map(plan => <article className="service-plan" key={plan.id}>
        <h3>{planName(plan, t)}</h3>
        <strong className="service-price">{planPrice(plan, t)}</strong>
        <ul>
          <li><Check size={16} aria-hidden="true" />{t('Nộp hồ sơ và quản lý cơ sở sau khi được duyệt', 'Submit an application and manage an approved listing')}</li>
          <li><Check size={16} aria-hidden="true" />{plan.id === 'advanced'
            ? t('Xuất báo cáo hoạt động dạng CSV', 'Export activity reports as CSV')
            : t('Xem báo cáo hoạt động', 'View activity reports')}</li>
        </ul>
        {plan.id === 'basic' && !data.canRegister && <button type="button" className="service-cta" disabled={busy || data.request?.status === 'pending'}
          onClick={() => updateRequest('/business/role', { plan: plan.id }, t('Không gửi được yêu cầu.', 'Could not submit your request.'))}>
          {roleRevoked ? t('Gửi yêu cầu cấp lại vai trò', 'Request Business role again') : t('Gửi yêu cầu cấp vai trò', 'Request Business role')}
        </button>}
        {plan.id === 'advanced' && data.activePlan?.id !== 'advanced' && <button type="button" className="service-cta"
          disabled={busy || !data.paymentEnabled || data.openPayment?.status === 'review'} onClick={checkout}>
          {data.openPayment?.status === 'pending' ? t('Tiếp tục thanh toán', 'Continue payment') : t('Thanh toán qua payOS', 'Pay with payOS')}
        </button>}
      </article>)}
    </div>}
    {data && <p className="service-note">{data.paymentEnabled
      ? t('Gói Nâng cao được kích hoạt sau khi payOS xác nhận thanh toán. Hồ sơ đăng ký doanh nghiệp vẫn cần Admin duyệt.', 'payOS confirmation activates the Advanced plan. An administrator still reviews business applications.')
      : t('Thanh toán payOS tạm thời chưa khả dụng.', 'payOS payments are currently unavailable.')}</p>}
    {data && <div className="service-owned" aria-live="polite">
      <h3>{t('Yêu cầu cấp vai trò của tôi', 'My Business role request')}</h3>
      <div className="service-record">
        {(data.activePlan || data.request) && <div>
          <strong>{planName(data.activePlan || data.request.plan, t)}</strong>
          {data.request?.reason && <small>{data.request.reason}</small>}
        </div>}
        {data.canRegister || data.request
          ? <ApplicationStatus status={data.canRegister ? 'approved' : data.request.status} />
          : <span className="service-status service-status--draft">{t('Chưa đăng ký', 'Not registered')}</span>}
        {!data.canRegister && data.request?.status === 'pending' && <button type="button" className="btn btn-outline" disabled={busy}
          onClick={() => updateRequest('/business/role/cancel', {}, t('Không hủy được yêu cầu.', 'Could not cancel your request.'))}>
          {t('Hủy yêu cầu', 'Cancel request')}
        </button>}
      </div>
      {data.canRegister && hasBusinessRole && <Link className="service-cta" to="/business/registration">
        {t('Đăng ký doanh nghiệp', 'Register a business')}
      </Link>}
    </div>}
    {!!data?.payments?.length && <section className="service-owned" aria-live="polite">
      <h3>{t('Lịch sử thanh toán', 'Payment history')}</h3>
      <PaymentRecords payments={data.payments} checking={checking || busy} onSync={syncPayment} />
    </section>}
  </div>;
}

export function AdminBusinessPayments({ businessId }) {
  const { t } = usePreferences();
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/admin/business/payments', { params: { businessId }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ businessId, revision, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ businessId, revision, error: true }); });
    return () => controller.abort();
  }, [businessId, revision]);
  const current = result?.businessId === businessId && result?.revision === revision ? result : null;
  return <section className={businessId ? 'service-owned' : 'service-panel'}>
    <header className="service-panel-heading">
      <h3>{t('Giao dịch payOS', 'payOS transactions')}</h3>
      <button type="button" onClick={() => setRevision(value => value + 1)}>{t('Tải lại', 'Reload')}</button>
    </header>
    {!current && <p role="status">{t('Đang tải giao dịch…', 'Loading payments…')}</p>}
    {current?.error && <p role="alert">{t('Không tải được lịch sử thanh toán.', 'Could not load payments.')}</p>}
    {current?.data && <PaymentRecords payments={current.data} />}
  </section>;
}

export function AdminBusinessRoleRequests() {
  const { t } = usePreferences();
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/admin/business/role-requests', { signal: controller.signal }).then(({ data }) => {
      setRequests(data);
      setError('');
    }).catch(() => {
      if (!controller.signal.aborted) setError(t('Không tải được yêu cầu cấp vai trò.', 'Could not load Business role requests.'));
    });
    return () => controller.abort();
  }, [revision, t]);

  async function decide(request, action) {
    const reason = action === 'reject' ? window.prompt(t('Lý do từ chối cấp vai trò Business', 'Reason for rejecting the Business role request'))?.trim() : '';
    if (action === 'reject' && !reason) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/admin/business/role-requests/${request.userId}/decision`, { action, reason, plan: request.plan.id });
      setRequests(current => current.map(item => item.userId === request.userId ? { ...item, ...data } : item));
      toast.success(t('Đã lưu quyết định cấp vai trò.', 'Role decision saved.'));
    } catch (error) {
      toast.error(error.response?.data?.message || t('Không lưu được quyết định.', 'Could not save the decision.'));
    } finally {
      setBusy(false);
    }
  }
  return <section className="service-panel" aria-labelledby="role-requests-title">
    <header className="service-panel-heading">
      <h2 id="role-requests-title">{t('Yêu cầu cấp vai trò Business', 'Business role requests')}</h2>
      <button type="button" disabled={busy} onClick={() => setRevision(value => value + 1)}>{t('Tải lại', 'Reload')}</button>
    </header>
    {error && <p role="alert">{error}</p>}
    {!requests && !error && <p role="status">{t('Đang tải yêu cầu…', 'Loading requests…')}</p>}
    {requests?.length === 0 && <p>{t('Chưa có yêu cầu.', 'No role requests.')}</p>}
    {requests?.map(request => <article className="service-record" key={request.userId}>
      <div><strong>{request.name}</strong><small>{request.email}</small>
        <small>{planName(request.plan, t)} · {planPrice(request.plan, t)}</small>
        {request.reason && <small>{request.reason}</small>}
      </div>
      <ApplicationStatus status={request.status} />
      {request.status === 'pending' && <div className="service-record-actions">
        <button type="button" className="business-primary-button" disabled={busy} onClick={() => decide(request, 'approve')}>{t('Duyệt và cấp vai trò', 'Approve and grant role')}</button>
        <button type="button" disabled={busy} onClick={() => decide(request, 'reject')}>{t('Từ chối', 'Reject')}</button>
      </div>}
    </article>)}
  </section>;
}

export function AdminBusinessDirectory({ businesses, busy, onSuspend }) {
  const { t } = usePreferences();
  const [selected, setSelected] = useState('');
  const [section, setSection] = useState('services');
  const business = businesses.find(item => item.id === selected) ?? businesses[0];
  return <section className="service-panel service-directory" aria-labelledby="service-directory-title">
    <header className="service-panel-heading">
      <h2 id="service-directory-title">{t('Theo dõi doanh nghiệp', 'Business directory')}</h2>
      {businesses.length > 1 && <select aria-label={t('Chọn doanh nghiệp', 'Select a business')} value={business?.id} onChange={event => setSelected(event.target.value)}>
        {businesses.map(item => <option key={item.id} value={item.id}>{item.name} · DN{item.id}</option>)}
      </select>}
    </header>
    {business ? <>
      <div className="service-business-header">
        <span className="service-business-icon"><Building2 size={24} aria-hidden="true" /></span>
        <div><h3>{business.name}</h3><p>{t('Mã doanh nghiệp', 'Business code')} <strong>DN{business.id}</strong></p>
          <ActivityStatus active={business.isActive} /></div>
      </div>
      <nav className="service-nav" aria-label={t('Thông tin doanh nghiệp', 'Business details')}>
        {[
          ['general', t('Thông tin chung', 'Overview')],
          ['users', t('Người dùng', 'Users')],
          ['services', t('Dịch vụ', 'Services')],
          ['payments', t('Lịch sử thanh toán', 'Payments')]
        ].map(([id, label]) => <button type="button" key={id} aria-pressed={section === id} onClick={() => setSection(id)}>{label}</button>)}
      </nav>
      {section === 'general' && <dl className="service-details">
        <dt>{t('Địa chỉ', 'Address')}</dt><dd>{business.address || '—'}</dd>
        <dt>{t('Liên hệ', 'Contact')}</dt><dd>{business.contact || '—'}</dd>
      </dl>}
      {section === 'users' && (business.managers.length ? business.managers.map(manager => <div className="service-record" key={manager.id}>
        <div><strong>{manager.name}</strong><small>{manager.email}</small></div>
        <ActivityStatus active={manager.status === 'active'} />
        {manager.status === 'active' && <button type="button" disabled={busy} onClick={() => onSuspend(business, manager)}>{t('Đình chỉ quyền', 'Suspend access')}</button>}
      </div>) : <p>{t('Chưa có người quản lý.', 'No managers yet.')}</p>)}
      {section === 'services' && <div className="service-owned">
        <h3>{t('Gói quyền của người quản lý', 'Manager role plans')}</h3>
        {!business.managers.some(manager => manager.rolePlan) && <p>{t('Chưa có gói quyền Business.', 'No Business role plan.')}</p>}
        {business.managers.filter(manager => manager.rolePlan).map(manager => <div className="service-record" key={manager.id}>
          <Package size={20} aria-hidden="true" />
          <div><strong>{manager.name}</strong><small>{planName(manager.rolePlan, t)}</small></div>
        </div>)}
      </div>}
      {section === 'payments' && <AdminBusinessPayments businessId={business.id} />}
    </> : <p>{t('Chưa có doanh nghiệp được duyệt.', 'No approved businesses yet.')}</p>}
  </section>;
}
