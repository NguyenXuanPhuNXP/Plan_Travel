import { usePreferences } from '../context/PreferencesContext';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, Plus, Store } from 'lucide-react';
import Layout from '../Components/Layout/Layout';
import { BusinessChart, BusinessTimeFilter, EmptyState, typeLabels, useBusinessSelection } from './businessShared';
import './Business.css';
import './BusinessOverview.css';

const formatNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export default function BusinessOverview() {
  const { t } = usePreferences();
  const [range, setRange] = useState({ from: '', to: '' });
  const { businesses, businessId, selected, dashboard, loading, error, retry, selectBusiness } =
    useBusinessSelection({ loadDashboard: true, ...range });

  const business = dashboard?.business ?? selected;
  const stats = dashboard?.stats;
  const reviewsUrl = `/business/reviews?businessId=${businessId}`;

  return (
    <Layout>
      <div className="business-page business-overview">
        <header className="business-overview-heading">
          <div>
            <h1>{t("Tổng quan cơ sở", "Business overview")}</h1>
            <p>{t("Theo dõi hoạt động và đánh giá của khách tại cơ sở bạn quản lý.", "Track activity and guest reviews for businesses you manage.")}</p>
          </div>
          {businesses.length > 1 && (
            <label className="business-inline-select">
              <span>{t("Cơ sở đang xem", "Business")}</span>
              <select value={businessId} onChange={event => selectBusiness(event.target.value)}>
                {businesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
        </header>

        {error && (
          <div className="business-alert business-overview-error" role="alert">
            <p>{error}</p>
            <button type="button" className="business-secondary-button" onClick={retry}>{t("Thử lại", "Retry")}</button>
          </div>
        )}

        {business && (
          <section className="business-overview-property" aria-labelledby="business-property-name">
            <div className="business-overview-property-info">
              <p className="business-overview-status">
                {business.isActive ? t('Đang hoạt động', "Active") : t('Tạm ngừng', "Suspended")}
                {typeLabels[business.type] && <span>{typeLabels[business.type]}</span>}
              </p>
              <h2 id="business-property-name">{business.name}</h2>
              {business.address && <p className="business-overview-address"><MapPin size={18} aria-hidden="true" />{business.address}</p>}
              <nav className="business-overview-actions" aria-label={t("Thao tác với cơ sở", "Business actions")}>
                <Link className="btn btn-primary" to={`/business/${businessId}/edit?businessId=${businessId}`}>{t("Chỉnh sửa thông tin", "Edit details")}</Link>
                <Link className="btn btn-outline" to={reviewsUrl}>{t("Đánh giá", "Reviews")}</Link>
                <Link className="btn btn-outline" to={`/business/reports?businessId=${businessId}`}>{t("Báo cáo", "Reports")}</Link>
              </nav>
            </div>
            {business.imageUrl && (
              <img className="business-overview-cover" src={business.imageUrl} alt="" onError={event => { event.currentTarget.hidden = true; }} />
            )}
          </section>
        )}

        {!loading && !error && !business && (
          <section className="business-overview-property" aria-labelledby="business-empty-title">
            <div className="business-overview-property-info">
              <Store size={26} aria-hidden="true" />
              <h2 id="business-empty-title">{t("Chưa có cơ sở được cấp quyền", "You don’t manage any businesses yet")}</h2>
              <p>{t("Gửi hồ sơ để đăng ký địa điểm mới hoặc yêu cầu quyền quản lý cơ sở đã có trên PlanTravel.", "Apply to list a new business or request access to an existing listing on PlanTravel.")}</p>
              <div className="business-overview-actions">
                <Link className="btn btn-primary" to="/business/registration"><Plus size={17} aria-hidden="true" />{t(" Đăng ký cơ sở", " Register a business")}</Link>
                <Link className="btn btn-outline" to="/business/places">{t("Xem cơ sở du lịch", "Browse travel businesses")}</Link>
              </div>
            </div>
          </section>
        )}

        {business && (
          <section className="business-overview-activity" aria-labelledby="business-activity-title">
            <h2 id="business-activity-title">{t("Hoạt động của cơ sở", "Business activity")}</h2>
            <BusinessTimeFilter from={range.from} to={range.to} onRange={(from, to) => setRange({ from, to })} />
            {stats && (
              <dl className="business-overview-metrics">
                {[
                  [t('Lịch trình có cơ sở', "Itineraries featuring this business"), stats.itineraryCount],
                  [t('Chuyến hoàn thành', "Completed trips"), stats.completedTripCount],
                  [t('Check-in hợp lệ', "Verified check-ins"), stats.checkinCount],
                  [t('Điểm trung bình', "Average rating"), stats.averageRating, t(`${stats.reviewCount ?? 0} đánh giá`, `${stats.reviewCount ?? 0} reviews`)],
                ].map(([label, value, detail]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value == null ? '—' : formatNumber.format(value)}</dd>
                    {detail && <dd className="business-overview-metric-detail">{detail}</dd>}
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}

        {loading && <div className="business-loading" role="status">{t("Đang tải dữ liệu cơ sở…", "Loading business activity…")}</div>}

        {dashboard && (
          <div className="business-overview-details">
            <section className="business-section business-overview-panel">
              <h2>{t("Hoạt động theo ngày", "Activity by day")}</h2>
              {dashboard.trend?.length
                ? <BusinessChart rows={dashboard.trend} />
                : <EmptyState title={t("Chưa có hoạt động trong khoảng này", "No activity for these dates")}>{t("Chọn khoảng thời gian khác để xem thêm.", "Choose a different date range.")}</EmptyState>}
            </section>
            <section className="business-section business-overview-panel">
              <div className="business-section-heading">
                <h2>{t("Đánh giá gần đây", "Recent reviews")}</h2>
                <Link className="business-overview-more" to={reviewsUrl}>{t("Xem tất cả ", "View all ")}<ArrowRight size={16} aria-hidden="true" /></Link>
              </div>
              {dashboard.reviews?.length ? dashboard.reviews.slice(0, 3).map(review => (
                <article className="business-review business-overview-review" key={review.id}>
                  <div className="business-review-head">
                    <strong>{review.author?.name || t('Khách', "Guest")}</strong>
                    <span className="business-badge">{formatNumber.format(review.rating)}/5</span>
                  </div>
                  <p>{review.content}</p>
                  <small>{review.verifiedVisit ? t('Đã xác nhận ghé thăm', "Verified visit") : t('Chưa xác nhận ghé thăm', "Unverified visit")}</small>
                </article>
              )) : <EmptyState title={t("Chưa có đánh giá trong khoảng này", "No reviews for these dates")}>{t("Đánh giá mới sẽ xuất hiện tại đây.", "New reviews will appear here.")}</EmptyState>}
            </section>
          </div>
        )}
      </div>
    </Layout>
  );
}
