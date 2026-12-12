import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, Plus, Store } from 'lucide-react';
import Layout from '../Components/Layout/Layout';
import { BusinessChart, BusinessTimeFilter, EmptyState, typeLabels, useBusinessSelection } from './businessShared';
import './Business.css';
import './BusinessOverview.css';

const formatNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export default function BusinessOverview() {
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
            <h1>Tổng quan cơ sở</h1>
            <p>Theo dõi hoạt động và đánh giá của khách tại cơ sở bạn quản lý.</p>
          </div>
          {businesses.length > 1 && (
            <label className="business-inline-select">
              <span>Cơ sở đang xem</span>
              <select value={businessId} onChange={event => selectBusiness(event.target.value)}>
                {businesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
        </header>

        {error && (
          <div className="business-alert business-overview-error" role="alert">
            <p>{error}</p>
            <button type="button" className="business-secondary-button" onClick={retry}>Thử lại</button>
          </div>
        )}

        {business && (
          <section className="business-overview-property" aria-labelledby="business-property-name">
            <div className="business-overview-property-info">
              <p className="business-overview-status">
                {business.isActive ? 'Đang hoạt động' : 'Tạm ngừng'}
                {typeLabels[business.type] && <span>{typeLabels[business.type]}</span>}
              </p>
              <h2 id="business-property-name">{business.name}</h2>
              {business.address && <p className="business-overview-address"><MapPin size={18} aria-hidden="true" />{business.address}</p>}
              <nav className="business-overview-actions" aria-label="Thao tác với cơ sở">
                <Link className="btn btn-primary" to={`/business/${businessId}/edit?businessId=${businessId}`}>Chỉnh sửa thông tin</Link>
                <Link className="btn btn-outline" to={reviewsUrl}>Đánh giá</Link>
                <Link className="btn btn-outline" to={`/business/reports?businessId=${businessId}`}>Báo cáo</Link>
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
              <h2 id="business-empty-title">Chưa có cơ sở được cấp quyền</h2>
              <p>Gửi hồ sơ để đăng ký địa điểm mới hoặc yêu cầu quyền quản lý cơ sở đã có trên PlanTravel.</p>
              <div className="business-overview-actions">
                <Link className="btn btn-primary" to="/business/registration"><Plus size={17} aria-hidden="true" /> Đăng ký cơ sở</Link>
                <Link className="btn btn-outline" to="/business/places">Xem cơ sở du lịch</Link>
              </div>
            </div>
          </section>
        )}

        {business && (
          <section className="business-overview-activity" aria-labelledby="business-activity-title">
            <h2 id="business-activity-title">Hoạt động của cơ sở</h2>
            <BusinessTimeFilter from={range.from} to={range.to} onRange={(from, to) => setRange({ from, to })} />
            {stats && (
              <dl className="business-overview-metrics">
                {[
                  ['Lịch trình có cơ sở', stats.itineraryCount],
                  ['Chuyến hoàn thành', stats.completedTripCount],
                  ['Check-in hợp lệ', stats.checkinCount],
                  ['Điểm trung bình', stats.averageRating, `${stats.reviewCount ?? 0} đánh giá`],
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

        {loading && <div className="business-loading" role="status">Đang tải dữ liệu cơ sở…</div>}

        {dashboard && (
          <div className="business-overview-details">
            <section className="business-section business-overview-panel">
              <h2>Hoạt động theo ngày</h2>
              {dashboard.trend?.length
                ? <BusinessChart rows={dashboard.trend} />
                : <EmptyState title="Chưa có hoạt động trong khoảng này">Chọn khoảng thời gian khác để xem thêm.</EmptyState>}
            </section>
            <section className="business-section business-overview-panel">
              <div className="business-section-heading">
                <h2>Đánh giá gần đây</h2>
                <Link className="business-overview-more" to={reviewsUrl}>Xem tất cả <ArrowRight size={16} aria-hidden="true" /></Link>
              </div>
              {dashboard.reviews?.length ? dashboard.reviews.slice(0, 3).map(review => (
                <article className="business-review business-overview-review" key={review.id}>
                  <div className="business-review-head">
                    <strong>{review.author?.name || 'Khách'}</strong>
                    <span className="business-badge">{formatNumber.format(review.rating)}/5</span>
                  </div>
                  <p>{review.content}</p>
                  <small>{review.verifiedVisit ? 'Đã xác nhận ghé thăm' : 'Chưa xác nhận ghé thăm'}</small>
                </article>
              )) : <EmptyState title="Chưa có đánh giá trong khoảng này">Đánh giá mới sẽ xuất hiện tại đây.</EmptyState>}
            </section>
          </div>
        )}
      </div>
    </Layout>
  );
}
