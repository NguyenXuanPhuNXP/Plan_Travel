import { usePreferences } from '../context/PreferencesContext';
import React from 'react';
import Layout from '../Components/Layout/Layout';
import { useAuth } from '../context/AuthContext';
import { useTrips } from '../context/TripContext';
import { TRENDING_DESTINATIONS } from '../utils/mockData';
import {
  Calendar,
  MapPin,
  ArrowRight,
  Plus,
  Clock,
  Navigation
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { format, differenceInCalendarDays } from 'date-fns';
import './Dashboard.css';
import { tripStatusLabel } from '../utils/tripStatus';
import { destinationImage, handleImageError } from '../utils/destinationImages';

const Dashboard = () => {
  const { t, language } = usePreferences();
  const { user } = useAuth();
  const { trips } = useTrips();

  const upcomingTrip = trips.find(t => t.status === 'generated') || trips.find(t => t.status === 'draft');

  const recentTrips = [...trips]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 4);

  const getDaysLeft = (dateStr) => {
    try {
      if (!dateStr) return '';
      const diff = differenceInCalendarDays(new Date(dateStr), new Date());
      if (diff > 0) return t(`Còn ${diff} ngày nữa`, `${diff} more days`);
      if (diff === 0) return t('Khởi hành hôm nay!', "Departure is today!");
      return t('Đã qua ngày khởi hành', "Departure date has passed");
    } catch {
      return '';
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('Chào buổi sáng', "Good morning");
    if (hour < 18) return t('Chào buổi chiều', "Good afternoon");
    return t('Chào buổi tối', "Good evening");
  };

  const getLocationsArray = (tripObj) => {
    if (!tripObj) return [];
    if (Array.isArray(tripObj.locations)) return tripObj.locations;
    if (Array.isArray(tripObj.items)) return tripObj.items;
    return [];
  };

  return (
    <Layout>
      <div className="dashboard-container">
        {/* Welcome Header */}
        <div className="dashboard-header">
          <div className="dashboard-welcome">
            <h1 className="dashboard-title">
              {getGreeting()}, {(user?.fullName || user?.name)?.split(' ').at(-1) || t('bạn', "traveler")}
            </h1>
            <p className="dashboard-subtitle">
              {t("Khám phá các điểm đến và quản lý lịch trình cho chuyến đi tiếp theo của bạn.", "Explore destinations and manage the itinerary for your next trip.")}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <Link to="/planner/map" className="btn btn-primary dashboard-new-trip-btn">
              <MapPin size={18} />
              <span>{t("Lập kế hoạch thủ công", "Plan manually")}</span>
            </Link>
            <Link to="/planner" className="btn btn-outline">
              <Plus size={18} />
              <span>{t("Lập kế hoạch AI", "Plan with AI")}</span>
            </Link>
          </div>
        </div>

        {/* Featured Trip Card */}
        {upcomingTrip ? (
          <div className="dashboard-featured-hero">
            <img alt="" onError={handleImageError}
              className="dashboard-hero-bg"
              src={destinationImage(upcomingTrip.destination, getLocationsArray(upcomingTrip)[0]?.image)}
            />
            <div className="dashboard-hero-overlay" />
            <div className="dashboard-hero-content">
              <div className="dashboard-hero-top">
                <span className="dashboard-hero-status">{tripStatusLabel(upcomingTrip.status, language)}</span>
                <span className="dashboard-hero-countdown">
                  <Clock size={13} /> {getDaysLeft(upcomingTrip.startDate)}
                </span>
              </div>

              <div className="dashboard-hero-main">
                <h2 className="dashboard-hero-title">{upcomingTrip.title || upcomingTrip.name}</h2>
                <div className="dashboard-hero-meta">
                  <div className="dashboard-hero-meta-item">
                    <Calendar size={15} />
                    <span>
                      {upcomingTrip.startDate ? format(new Date(upcomingTrip.startDate), language === 'en' ? 'MMM d, yyyy' : 'dd/MM/yyyy') : t('Chưa định ngày', "Dates undecided")}
                      {upcomingTrip.endDate ? ` — ${format(new Date(upcomingTrip.endDate), language === 'en' ? 'MMM d, yyyy' : 'dd/MM/yyyy')}` : ''}
                    </span>
                  </div>
                  <div className="dashboard-hero-meta-item">
                    <MapPin size={15} />
                    <span>{getLocationsArray(upcomingTrip).length}{t(" điểm đến", " destinations")}</span>
                  </div>
                </div>
              </div>

              <div className="dashboard-hero-actions">
                <Link to={`/trip/${upcomingTrip.id}`} className="btn btn-primary">
                  <span>{t("Xem chi tiết", "View details")}</span>
                  <ArrowRight size={16} />
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="dashboard-hero-empty">
            <div className="dashboard-hero-empty-content">
              <h2 className="dashboard-hero-empty-title">{trips.length ? t('Sẵn sàng cho hành trình tiếp theo?', "Ready for your next trip?") : t('Bạn chưa có kế hoạch nào', "You haven’t made a plan yet")}</h2>
              <p className="dashboard-hero-empty-desc">
                {t("Bắt đầu tạo lịch trình và lựa chọn các điểm đến thú vị ngay hôm nay.", "Create an itinerary and pick places to visit.")}
              </p>
              <div className="dashboard-empty-actions">
                <Link to="/planner/map" className="btn btn-primary">
                  <MapPin size={18} />{t(" Lập kế hoạch thủ công", " Plan manually")}
                </Link>
                <Link to="/planner" className="btn btn-outline">
                  <Plus size={18} />{t(" Lập kế hoạch AI", " Plan with AI")}
                </Link>
              </div>
            </div>
            <Link to="/explore?q=H%E1%BB%99i%20An" className="dashboard-inspiration" aria-label={t("Khám phá Hội An", "Explore Hội An")}>
              <img src={destinationImage('Hội An')} alt={t("Phố cổ Hội An", "Hội An Ancient Town")} onError={handleImageError} />
              <span>Hội An, Việt Nam <ArrowRight size={20} /></span>
            </Link>
          </div>
        )}

        {/* Quick Stats Strip */}
        <div className="dashboard-stats-strip">
          <div className="dashboard-stat-box">
            <div className="dashboard-stat-num">{trips.length}</div>
            <div className="dashboard-stat-name">{t("Tổng chuyến đi", "Total trips")}</div>
          </div>
          <div className="dashboard-stat-divider" />
          <div className="dashboard-stat-box">
            <div className="dashboard-stat-num">
              {trips.reduce((acc, t) => acc + getLocationsArray(t).length, 0)}
            </div>
            <div className="dashboard-stat-name">{t("Điểm đến đã lưu", "Saved destinations")}</div>
          </div>
          <div className="dashboard-stat-divider" />
          <div className="dashboard-stat-box">
            <div className="dashboard-stat-num">
              {trips.filter(t => t.status === 'completed').length}
            </div>
            <div className="dashboard-stat-name">{t("Chuyến đi hoàn thành", "Completed trips")}</div>
          </div>
        </div>

        {/* Recent Trips */}
        <section className="dashboard-section">
          <div className="dashboard-section-header">
            <div>
              <h2 className="dashboard-section-title">{t("Kế hoạch gần đây", "Recent plans")}</h2>
              <p className="dashboard-section-subtitle">{t("Danh sách các chuyến đi đã tạo", "Trips you’ve created")}</p>
            </div>
            <Link to="/history" className="dashboard-view-all">
              <span>{t("Xem tất cả (", "View all (")}{trips.length})</span>
              <ArrowRight size={15} />
            </Link>
          </div>

          <div className="dashboard-trips-grid">
            {recentTrips.length > 0 ? (
              recentTrips.map((trip) => {
                const locs = getLocationsArray(trip);
                return (
                  <Link key={trip.id} to={`/trip/${trip.id}`} className="card dashboard-trip-postcard">
                    <div className="dashboard-postcard-img-box">
                      <img
                        src={destinationImage(trip.destination, locs[0]?.image)}
                        onError={handleImageError} loading="lazy"
                        alt={trip.title || trip.name}
                        className="dashboard-postcard-img"
                      />
                      <div className="dashboard-postcard-tag">
                        {tripStatusLabel(trip.status, language)}
                      </div>
                    </div>

                    <div className="dashboard-postcard-body">
                      <h3 className="dashboard-postcard-title">{trip.title || trip.name}</h3>
                      <div className="dashboard-postcard-meta">
                        <div className="dashboard-postcard-meta-line">
                          <Calendar size={14} className="dashboard-meta-icon" />
                          <span>{trip.startDate ? format(new Date(trip.startDate), language === 'en' ? 'MMM d, yyyy' : 'dd/MM/yyyy') : t('Chưa định ngày', "Dates undecided")}</span>
                        </div>
                        <div className="dashboard-postcard-meta-line">
                          <Navigation size={14} className="dashboard-meta-icon" />
                          <span>{locs.length}{t(" điểm ghé thăm", " stops")}</span>
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })
            ) : (
              <div className="dashboard-trips-empty card">
                <p>{t("Chưa có chuyến đi nào được lưu. Bấm vào nút \"Tạo kế hoạch mới\" để bắt đầu.", "You haven’t saved any trips. Select “Plan a new trip” to get started.")}</p>
              </div>
            )}
          </div>
        </section>

        {/* Trending Destinations */}
        <section className="dashboard-section">
          <div className="dashboard-section-header">
            <div>
              <h2 className="dashboard-section-title">{t("Điểm đến nổi bật", "Featured destinations")}</h2>
              <p className="dashboard-section-subtitle">{t("Các địa điểm du lịch phổ biến", "Popular places to visit")}</p>
            </div>
          </div>

          <div className="dashboard-destinations-grid">
            {TRENDING_DESTINATIONS.map((dest) => (
              <Link to={`/explore?q=${encodeURIComponent(dest.name)}`} key={dest.id} className="dashboard-dest-card">
                <img src={destinationImage(dest.name)} alt={dest.name} className="dashboard-dest-img" onError={handleImageError} loading="lazy" />
                <div className="dashboard-dest-overlay" />
                <div className="dashboard-dest-info">
                  <h3 className="dashboard-dest-name">{dest.name}</h3>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </Layout>
  );
};

export default Dashboard;
