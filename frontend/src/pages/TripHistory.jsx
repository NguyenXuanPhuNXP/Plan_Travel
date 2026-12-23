import { usePreferences } from '../context/PreferencesContext';
import React, { useEffect } from 'react';
import { toast } from '../services/toast';
import { useDraft } from '../hooks/useDraft';
import Layout from '../Components/Layout/Layout';
import { useTrips } from '../context/TripContext';
import { useAuth } from '../context/AuthContext';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  MapPin,
  Calendar,
  ChevronRight,
  TrendingUp,
  Clock,
  CheckCircle2,
  CalendarDays,
  Trash2,
  Loader2
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import './TripHistory.css';
import { tripStatusLabel } from '../utils/tripStatus';
import { destinationImage, handleImageError } from '../utils/destinationImages';

const TripHistory = () => {
  const { t, language, locale } = usePreferences();
  const safeFormatDate = (value) => {
    if (!value) return '--/--/----';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '--/--/----' : format(date, language === 'en' ? 'MMM d, yyyy' : 'dd/MM/yyyy');
  };
  const { trips, deleteTrip, fetchTrips, loading, error } = useTrips();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useDraft('trip:history', 'tab', 'all');
  const [searchQuery, setSearchQuery] = useDraft('trip:history', 'search', '');
  const handleDelete = async id => {
    if (!window.confirm(t('Xóa kế hoạch này?', "Delete this itinerary?"))) return;
    try {
      await deleteTrip(id);
      toast.success(t('Đã xóa kế hoạch.', 'Itinerary deleted.'));
    } catch (err) { toast.error(err.response?.data?.message || t('Không thể xóa kế hoạch.', "Could not delete the itinerary.")); }
  };

  useEffect(() => {
    fetchTrips();
  }, [fetchTrips]);

  const filteredTrips = trips.filter(trip => {
    const title = trip.title || trip.name || '';
    const matchesSearch = title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesTab = activeTab === 'all' || trip.status === activeTab;
    return matchesSearch && matchesTab;
  });

  const getStatusColor = (status) => {
    switch (status) {
      case 'draft': return 'var(--text-muted)';
      case 'generated': return 'var(--secondary)';
      case 'cancelled': return 'var(--accent-danger)';
      case 'completed': return 'var(--text-muted)';
      default: return 'var(--text-main)';
    }
  };

  const tabs = [
    { id: 'all', label: t('Tất cả', "All"), icon: TrendingUp },
    { id: 'draft', label: t('Bản nháp', "Draft"), icon: Clock },
    { id: 'generated', label: t('Sẵn sàng', "Ready"), icon: CalendarDays },
    { id: 'completed', label: t('Hoàn thành', "Completed"), icon: CheckCircle2 },
    { id: 'cancelled', label: t('Đã hủy', "Canceled"), icon: Trash2 },
  ];

  return (
    <Layout>
      <div className="trip-history-container">
        <div className="trip-history-header">
          <div>
            <h1 className="trip-history-title">{t("Lịch sử chuyến đi", "Trip history")}</h1>
            <p className="trip-history-subtitle">{t("Quản lý và xem lại tất cả các hành trình của bạn.", "Manage and revisit your trips.")}</p>
          </div>
          <Link to="/planner" className="btn btn-primary">
            {t("Tạo kế hoạch mới", "Plan a new trip")}
          </Link>
        </div>

        {error && <p role="alert">{error}</p>}
        {/* Filters */}
        <div className="trip-history-filters">
          <div className="trip-history-search">
            <Search size={18} className="trip-history-search-icon" />
            <input
              type="text"
              placeholder={t("Tìm kiếm chuyến đi...", "Search trips…")}
              aria-label={t("Tìm kiếm chuyến đi", "Search trips")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="trip-history-search-input"
            />
          </div>

          <div className="trip-history-tabs">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                aria-pressed={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`trip-history-tab ${activeTab === tab.id ? 'active' : ''}`}
              >
                <tab.icon size={16} />
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Trips Grid */}
        <div className="trip-history-grid">
          <AnimatePresence>
            {loading && trips.length === 0 ? (
              <div className="trip-history-empty" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                <Loader2 className="animate-spin" size={20} />
                <span>{t("Đang tải danh sách chuyến đi...", "Loading trips…")}</span>
              </div>
            ) : filteredTrips.length > 0 ? filteredTrips.map((trip) => {
              const tripTitle = trip.title || trip.name || t('Chuyến đi chưa đặt tên', "Untitled trip");
              const locations = Array.isArray(trip.locations) && trip.locations.length > 0
                ? trip.locations
                : (Array.isArray(trip.items) ? trip.items : []);
              const firstLocName = (locations[0]?.name || locations[0]?.customName || t('Chưa có điểm', "No stops")).split(',')[0];
              const budgetVal = Number(trip.budget != null ? trip.budget : (trip.totalCost != null ? trip.totalCost : 0));

              const tripImage = destinationImage(trip.destination, locations[0]?.image || locations[0]?.imageUrl);

              return (
              <motion.div
                key={trip.id}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="card trip-history-card"
              >
                <div className="trip-history-img-wrapper">
                  <img
                    src={tripImage}
                    alt={tripTitle}
                    className="trip-history-img"
                    onError={handleImageError} loading="lazy"
                  />
                  <div
                    className="trip-history-img-badge"
                    style={{ color: getStatusColor(trip.status) }}
                  >
                    {tripStatusLabel(trip.status, language)}
                  </div>
                  {trip.owner && String(trip.owner.id) !== String(user?.id) && (
                    <div className="trip-history-badge-shared-float">
                      {t("Nhóm của ", "Group for ")}{trip.owner.name}
                    </div>
                  )}
                </div>

                <div className="trip-history-content">
                  <div className="trip-history-card-header">
                    <h3 className="trip-history-card-title">{tripTitle}</h3>
                    {String(trip.userId || trip.owner?.id) === String(user?.id) && <button onClick={() => handleDelete(trip.id)} className="trip-history-delete-btn" title={t("Xóa", "Delete")}>
                      <Trash2 size={18} />
                    </button>}
                  </div>

                  <div className="trip-history-meta">
                    <div className="trip-history-meta-item">
                      <Calendar size={16} />
                      <span>{safeFormatDate(trip.startDate)} - {safeFormatDate(trip.endDate)}</span>
                    </div>
                    <div className="trip-history-meta-item">
                      <MapPin size={16} />
                      <span>{locations.length}{t(" điểm đến · ", " destinations · ")}{firstLocName}...</span>
                    </div>
                  </div>

                  <div className="trip-history-footer">
                    <Link className="btn btn-outline" to={`/trip/${trip.id}#plan-editor-members`}>
                      {String(trip.userId || trip.owner?.id) === String(user?.id) ? t('Thêm thành viên', "Add members") : t('Thành viên', "Members")}
                    </Link>
                    <div className="trip-history-budget">
                      <span>{t("Ngân sách: ", "Budget: ")}</span>
                      {budgetVal.toLocaleString(locale)}{t("đ", " VND")}
                    </div>
                    <Link to={`/trip/${trip.id}`} className="trip-history-detail-link">
                      {t("Chi tiết ", "Details ")}<ChevronRight size={16} />
                    </Link>
                  </div>
                </div>
              </motion.div>
            );
            }) : (
              <div className="trip-history-empty">
                <p>{t("Không tìm thấy chuyến đi nào khớp với lựa chọn.", "No trips match your filters.")}</p>
              </div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </Layout>
  );
};

export default TripHistory;
