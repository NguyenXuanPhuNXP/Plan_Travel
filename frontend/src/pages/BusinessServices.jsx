import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Check, Package } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import api from '../services/apiClient';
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

export function BusinessProfileServices() {
  const { t } = usePreferences();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const load = () => {
      api.get('/business/mine').then(response => {
        if (active) {
          setData(response.data);
          setError(false);
        }
      }).catch(() => { if (active) setError(true); });
    };
    load();
    window.addEventListener('focus', load);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
    };
  }, [attempt]);

  const registrations = data?.applications.filter(item => item.kind !== 'change' && item.status !== 'approved');
  return <div className="service-panel service-panel-dialog">
    {error && <div role="alert" className="service-feedback">
      <span>{t('Không tải được dịch vụ doanh nghiệp.', 'Could not load business services.')}</span>
      <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Thử lại', 'Retry')}</button>
    </div>}
    {!data && !error && <p role="status">{t('Đang tải dịch vụ…', 'Loading services…')}</p>}
    {data && <div className="service-plan-grid">
      {data.plans.map(plan => <article className="service-plan" key={plan.id}>
        <h3>{planName(plan, t)}</h3>
        <strong className="service-price">{planPrice(plan, t)}</strong>
        <ul>
          <li><Check size={16} aria-hidden="true" />{t('Quản lý hồ sơ và đánh giá cơ sở', 'Manage your listing and reviews')}</li>
          <li><Check size={16} aria-hidden="true" />{plan.id === 'advanced'
            ? t('Đăng ký gói qua Admin', 'Plan enrollment via an administrator')
            : t('Sử dụng miễn phí sau khi được duyệt', 'Free to use after approval')}</li>
        </ul>
        <Link className="service-cta" to={`/business/registration?plan=${plan.id}`}>{t('Đăng ký ngay', 'Register now')}</Link>
      </article>)}
    </div>}
    {data && <p className="service-note">{t('Admin duyệt hồ sơ trước khi cấp quyền. Hiện chưa có thanh toán trực tuyến.', 'An administrator reviews each application. Online payments are currently unavailable.')}</p>}
    {data && <div className="service-owned">
      <h3>{t('Hồ sơ và gói của tôi', 'My applications and plans')}</h3>
      {!data.businesses.length && !registrations.length &&
        <p><span className="service-status service-status--draft">{t('Chưa đăng ký', 'Not registered')}</span></p>}
      {data.businesses.map(business => <article className="service-record" key={business.id}>
        <Building2 size={20} aria-hidden="true" />
        <div>
          <strong>{business.name}</strong>
          <small>{planName(business.servicePlan, t)} · DN{business.id}</small>
          {business.managementStatus === 'suspended' && <small>{t('Quyền quản lý bị đình chỉ', 'Management access suspended')}</small>}
        </div>
        <ActivityStatus active={business.isActive} />
      </article>)}
      {registrations.map(item => <article className="service-record" key={item.id}>
        <Package size={20} aria-hidden="true" />
        <div><Link to="/business/registration">{item.payload.name}</Link>
          <small>{item.servicePlan ? planName(item.servicePlan, t) : t('Hồ sơ doanh nghiệp', 'Business application')}</small>
          {item.reason && <small>{item.reason}</small>}
        </div>
        <ApplicationStatus status={item.status} />
      </article>)}
    </div>}
  </div>;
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
        <h3>{t('Dịch vụ đã đăng ký', 'Registered services')}</h3>
        <div className="service-record">
          <Package size={20} aria-hidden="true" />
          <div><strong>{planName(business.servicePlan, t)}</strong><small>{planPrice(business.servicePlan, t)}</small></div>
          <span className={`service-status service-status--${business.isActive ? 'approved' : 'suspended'}`}>
            {business.isActive ? t('Đang sử dụng', 'In use') : t('Tạm ngừng', 'Inactive')}
          </span>
        </div>
      </div>}
      {section === 'payments' && <p className="service-note">{t('Chưa có giao dịch trực tuyến.', 'No online transactions yet.')}</p>}
    </> : <p>{t('Chưa có doanh nghiệp được duyệt.', 'No approved businesses yet.')}</p>}
  </section>;
}
