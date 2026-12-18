import { usePreferences } from '../context/PreferencesContext';
import React, { useEffect, useMemo, useState } from 'react';
import AdminLayout from '../Components/AdminLayout/AdminLayout';
import { adminService } from '../services/adminService';
import { Calendar, Eye, RefreshCw, Route, Search, Trash2, Users } from 'lucide-react';
import './Admin.css';

const STATUS_LABELS = {
  draft: 'Sắp tới',
  generated: 'Đang đi',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy'
};

const VISIBILITY_LABELS = {
  private: 'Riêng tư',
  shared: 'Nhóm',
  public: 'Công khai',
  public_edit: 'Công khai sửa'
};

const formatDate = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('vi-VN');
};

const getStatusClass = (status) => {
  if (status === 'completed') return 'ok';
  if (status === 'cancelled') return 'warn';
  return 'info';
};

const getVisibilityClass = (visibility) => {
  if (visibility === 'private') return 'muted';
  if (visibility === 'public' || visibility === 'public_edit') return 'ok';
  return 'info';
};

const AdminPlans = () => {
  const { t } = usePreferences();
  const [plans, setPlans] = useState([]);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('');
  const [visibility, setVisibility] = useState('');
  const [loading, setLoading] = useState(false);
  const [detailLoadingId, setDetailLoadingId] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [total, setTotal] = useState(0);

  const loadPlans = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await adminService.getPlans({
        keyword: keyword.trim(),
        status,
        visibility,
        limit: 200,
        offset: 0
      });
      setPlans(Array.isArray(data?.items) ? data.items : []);
      setTotal(Number(data?.total || 0));
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể tải danh sách kế hoạch.', "Could not load itineraries."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPlans();
  }, []);

  const summary = useMemo(() => {
    const sharedCount = plans.filter((plan) => plan.visibility && plan.visibility !== 'private').length;
    const completedCount = plans.filter((plan) => plan.status === 'completed').length;
    return { sharedCount, completedCount };
  }, [plans]);

  const handleDeletePlan = async (id) => {
    if (!window.confirm(t('Xóa kế hoạch này? Hành động này sẽ xóa cả lịch trình chi tiết.', "Delete this itinerary and all its stops?"))) return;
    setErrorMessage('');
    try {
      await adminService.deletePlan(id);
      setPlans((prev) => prev.filter((plan) => String(plan.id) !== String(id)));
      setSelectedPlan((prev) => prev && String(prev.id) === String(id) ? null : prev);
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể xóa kế hoạch.', "Could not delete the itinerary."));
    }
  };

  const handleOpenPlan = async (id) => {
    setErrorMessage('');
    setDetailLoadingId(id);
    try {
      const detail = await adminService.getPlanById(id);
      setSelectedPlan(detail);
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể tải chi tiết kế hoạch.', "Could not load itinerary details."));
    } finally {
      setDetailLoadingId(null);
    }
  };

  return (
    <AdminLayout>
      <div className="admin-container">
        <div className="admin-header">
          <div>
            <h1 className="admin-title">{t("Quản lý kế hoạch", "Manage itineraries")}</h1>
            <p className="admin-subtitle">{t("Theo dõi các kế hoạch do user tạo, trạng thái chia sẻ và dữ liệu lịch trình.", "Review user itineraries, sharing settings, and stops.")}</p>
          </div>
          <button className="btn btn-outline" onClick={loadPlans}>
            <RefreshCw size={16} />{t(" Tải lại", " Refresh")}
          </button>
        </div>

        {errorMessage && <div className="admin-error-message">{errorMessage}</div>}

        <div className="admin-grid">
          <div className="card admin-stat-card admin-stat-card-compact">
            <div>
              <div className="admin-stat-label">{t("Tổng kế hoạch", "Total itineraries")}</div>
              <div className="admin-stat-value">{total}</div>
            </div>
            <div className="admin-stat-icon"><Route size={22} /></div>
          </div>
          <div className="card admin-stat-card admin-stat-card-compact">
            <div>
              <div className="admin-stat-label">{t("Có chia sẻ", "Shared")}</div>
              <div className="admin-stat-value">{summary.sharedCount}</div>
            </div>
            <div className="admin-stat-icon"><Users size={22} /></div>
          </div>
          <div className="card admin-stat-card admin-stat-card-compact">
            <div>
              <div className="admin-stat-label">{t("Hoàn thành", "Completed")}</div>
              <div className="admin-stat-value">{summary.completedCount}</div>
            </div>
            <div className="admin-stat-icon"><Calendar size={22} /></div>
          </div>
        </div>

        <div className="card admin-panel">
          <div className="admin-filters">
            <div className="admin-search-field">
              <Search size={16} />
              <input
                className="admin-input"
                placeholder={t("Tìm tên kế hoạch, user, email, điểm đến...", "Search itinerary name, user, email, or destination…")}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') loadPlans();
                }}
              />
            </div>
            <select className="admin-select" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">{t("Tất cả trạng thái", "All statuses")}</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <select className="admin-select" value={visibility} onChange={(event) => setVisibility(event.target.value)}>
              <option value="">{t("Tất cả chia sẻ", "All sharing settings")}</option>
              {Object.entries(VISIBILITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={loadPlans}>{t("Lọc", "Filter")}</button>
          </div>
        </div>

        <div className="card admin-panel">
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{t("Kế hoạch", "Itinerary")}</th>
                  <th>{t("Người tạo", "Created by")}</th>
                  <th>{t("Trạng thái", "Status")}</th>
                  <th>{t("Chia sẻ", "Sharing")}</th>
                  <th>{t("Dữ liệu", "Contents")}</th>
                  <th>{t("Cập nhật", "Updated")}</th>
                  <th>{t("Thao tác", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr key={plan.id}>
                    <td>
                      <strong>{plan.name || t('Kế hoạch chưa đặt tên', "Untitled itinerary")}</strong>
                      <div className="admin-muted-line">{plan.destination || plan.endLocation || plan.startLocation || '-'}</div>
                    </td>
                    <td>
                      <strong>{plan.owner?.fullName || t('Không rõ', "Unknown")}</strong>
                      <div className="admin-muted-line">{plan.owner?.email || '-'}</div>
                    </td>
                    <td>
                      <span className={`admin-badge ${getStatusClass(plan.status)}`}>
                        {STATUS_LABELS[plan.status] || plan.status || '-'}
                      </span>
                    </td>
                    <td>
                      <span className={`admin-badge ${getVisibilityClass(plan.visibility)}`}>
                        {VISIBILITY_LABELS[plan.visibility] || plan.visibility || '-'}
                      </span>
                    </td>
                    <td>
                      <div>{plan.itemCount || 0}{t(" điểm dừng", " stops")}</div>
                      <div className="admin-muted-line">{plan.collaboratorCount || 0}{t(" thành viên", " members")}</div>
                    </td>
                    <td>{formatDate(plan.updatedAt)}</td>
                    <td>
                      <div className="admin-actions">
                        <button className="btn btn-outline" onClick={() => handleOpenPlan(plan.id)} disabled={detailLoadingId === plan.id}>
                          <Eye size={16} /> {detailLoadingId === plan.id ? t('Đang mở...', "Opening…") : 'Xem'}
                        </button>
                        <button className="btn btn-danger" onClick={() => handleDeletePlan(plan.id)}>
                          <Trash2 size={16} />{t(" Xóa", " Delete")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && plans.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      {t("Không có kế hoạch nào phù hợp.", "No matching itineraries.")}
                    </td>
                  </tr>
                )}
                {loading && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      {t("Đang tải kế hoạch...", "Loading itineraries…")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {selectedPlan && (
          <div className="admin-modal-overlay" onClick={() => setSelectedPlan(null)}>
            <div className="card admin-modal-card admin-plan-detail" onClick={(event) => event.stopPropagation()}>
              <div className="admin-header" style={{ marginBottom: '0.75rem' }}>
                <div>
                  <h2 className="admin-title" style={{ fontSize: '1.2rem' }}>{selectedPlan.name || t('Chi tiết kế hoạch', "Itinerary details")}</h2>
                  <p className="admin-subtitle">
                    {t("Người tạo: ", "Created by: ")}{selectedPlan.owner?.fullName || '-'} · {selectedPlan.itemCount || 0}{t(" điểm dừng · ", " stops · ")}{selectedPlan.collaboratorCount || 0}{t(" thành viên", " members")}
                  </p>
                </div>
                <button className="btn btn-outline" onClick={() => setSelectedPlan(null)}>{t("Đóng", "Close")}</button>
              </div>

              <div className="admin-plan-meta-grid">
                <div>
                  <div className="admin-stat-label">{t("Trạng thái", "Status")}</div>
                  <span className={`admin-badge ${getStatusClass(selectedPlan.status)}`}>
                    {STATUS_LABELS[selectedPlan.status] || selectedPlan.status || '-'}
                  </span>
                </div>
                <div>
                  <div className="admin-stat-label">{t("Chia sẻ", "Sharing")}</div>
                  <span className={`admin-badge ${getVisibilityClass(selectedPlan.visibility)}`}>
                    {VISIBILITY_LABELS[selectedPlan.visibility] || selectedPlan.visibility || '-'}
                  </span>
                </div>
                <div>
                  <div className="admin-stat-label">{t("Cập nhật", "Updated")}</div>
                  <div>{formatDate(selectedPlan.updatedAt)}</div>
                </div>
              </div>

              <div className="admin-plan-detail-grid">
                {(selectedPlan.items || []).map((item) => (
                  <div className="admin-plan-stop" key={item.id}>
                    <div className="admin-plan-stop-index">#{item.sortOrder}</div>
                    <div>
                      <strong>{item.location?.name || t('Điểm chưa gắn location', "Stop without a saved place")}</strong>
                      <div className="admin-muted-line">{item.location?.address || item.note || '-'}</div>
                    </div>
                  </div>
                ))}
                {(!selectedPlan.items || selectedPlan.items.length === 0) && (
                  <div className="admin-inline-status">{t("Kế hoạch này chưa có điểm dừng chi tiết.", "This itinerary has no stops.")}</div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

export default AdminPlans;
