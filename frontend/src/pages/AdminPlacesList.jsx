import { usePreferences } from '../context/PreferencesContext';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminLayout from '../Components/AdminLayout/AdminLayout';
import { adminService } from '../services/adminService';
import { MapPin, Plus, Trash2, Search, Edit3, Eye, RefreshCw } from 'lucide-react';
import './Admin.css';

const AdminPlacesList = () => {
  const { t } = usePreferences();
  const navigate = useNavigate();
  const [tab, setTab] = useState('hot');
  const [hotLocations, setHotLocations] = useState([]);
  const [allLocations, setAllLocations] = useState([]);
  const [keyword, setKeyword] = useState('');
  const [addHotKeyword, setAddHotKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [addingHotId, setAddingHotId] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [rankStatus, setRankStatus] = useState(null);
  const [rankLoading, setRankLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const [hot, all] = await Promise.all([
        adminService.getHotLocations(),
        adminService.getLocations({ limit: 300, offset: 0 })
      ]);
      setHotLocations(Array.isArray(hot) ? hot : []);
      setAllLocations(Array.isArray(all?.items) ? all.items : []);
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể tải dữ liệu địa điểm.', "Could not load places."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
    adminService.getRankStatus().then(setRankStatus).catch(() => {});
  }, [loadData]);

  const handleRecomputeRank = async () => {
    setRankLoading(true);
    setErrorMessage('');
    try {
      const result = await adminService.recomputeRanks();
      setRankStatus({ status: 'succeeded', ...result });
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể cập nhật Rank.', "Could not update rankings."));
    } finally { setRankLoading(false); }
  };

  const filteredAllLocations = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    if (!key) return allLocations;
    return allLocations.filter((loc) => {
      const text = [
        loc.name,
        loc.category,
        loc.subcategory,
        loc.region,
        loc.city,
        loc.province,
        loc.address
      ].map((v) => String(v || '').toLowerCase()).join(' ');
      return text.includes(key);
    });
  }, [allLocations, keyword]);

  const addableLocations = useMemo(() => {
    const hotIds = new Set((hotLocations || []).map((item) => String(item.id)));
    const key = addHotKeyword.trim().toLowerCase();
    return (allLocations || [])
      .filter((item) => !hotIds.has(String(item.id)))
      .filter((item) => {
        if (!key) return true;
        const text = [
          item.name,
          item.category,
          item.subcategory,
          item.region,
          item.city,
          item.province,
          item.address
        ].map((v) => String(v || '').toLowerCase()).join(' ');
        return text.includes(key);
      })
      .slice(0, 60);
  }, [allLocations, hotLocations, addHotKeyword]);

  const handleAddHot = async (id) => {
    setAddingHotId(id);
    setErrorMessage('');
    try {
      await adminService.addHotLocation(id);
      await loadData();
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể thêm địa điểm hot.', "Could not add the trending place."));
    } finally {
      setAddingHotId(null);
    }
  };

  const handleRemoveHot = async (id) => {
    if (!window.confirm(t('Xóa địa điểm này khỏi danh sách hot?', "Remove this place from the trending list?"))) return;
    setErrorMessage('');
    try {
      await adminService.removeHotLocation(id);
      await loadData();
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể xóa địa điểm hot.', "Could not remove the trending place."));
    }
  };

  const handleDeleteLocation = async (id) => {
    if (!window.confirm(t('Bạn có chắc chắn muốn xóa location này?', "Delete this place?"))) return;
    setErrorMessage('');
    try {
      await adminService.deleteLocation(id);
      await loadData();
    } catch (error) {
      setErrorMessage(error.response?.data?.message || t('Không thể xóa location.', "Could not delete the place."));
    }
  };

  return (
    <AdminLayout>
      <div className="admin-container">
        <div className="admin-header">
          <div>
            <h1 className="admin-title">{t("Quản lý địa điểm", "Manage places")}</h1>
            <p className="admin-subtitle">{t("Danh sách tổng cho điểm hot.", "Trending places and the full place directory.")}</p>
          </div>
          <div className="admin-title-actions">
            <button className="btn btn-outline" onClick={handleRecomputeRank} disabled={rankLoading} title={rankStatus?.status || 'Rank'}>
              <RefreshCw size={16} /> {rankLoading ? t('Đang cập nhật Rank...', "Updating rankings…") : t('Cập nhật Rank', "Update rankings")}
            </button>
            <button className={`btn ${tab === 'hot' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab('hot')}>
              {t("Điểm hot", "Trending places")}
            </button>
            <button className={`btn ${tab === 'all' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab('all')}>
              {t("Sửa địa điểm", "Edit places")}
            </button>
          </div>
        </div>

        {errorMessage && <div className="admin-error-message">{errorMessage}</div>}
        {loading && <div className="admin-inline-status">{t("Đang tải dữ liệu...", "Loading places…")}</div>}

        {tab === 'hot' && (
          <>
            <div className="card admin-panel" style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <Search size={16} />
                <input
                  className="admin-input"
                  placeholder={t("Tìm location để thêm...", "Search for a place to add…")}
                  value={addHotKeyword}
                  onChange={(e) => setAddHotKeyword(e.target.value)}
                />
              </div>
              <div style={{ marginTop: '0.75rem', display: 'grid', gap: '0.5rem', maxHeight: '220px', overflow: 'auto' }}>
                {addableLocations.map((loc) => (
                  <div key={loc.id} className="card" style={{ padding: '0.6rem', display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>{loc.name}</div>
                      <div className="admin-subtitle" style={{ margin: 0 }}>{loc.region || loc.city || loc.address || '-'}</div>
                    </div>
                    <button className="btn btn-primary" onClick={() => handleAddHot(loc.id)} disabled={addingHotId === loc.id || addingHotId === String(loc.id)}>
                      <Plus size={14} /> {addingHotId === loc.id || addingHotId === String(loc.id) ? t('Đang thêm...', "Adding…") : t('Thêm', "Add")}
                    </button>
                  </div>
                ))}
                {!addableLocations.length && <div className="admin-inline-status">{t("Không có location khả dụng để thêm.", "No places available to add.")}</div>}
              </div>
            </div>

            <div className="admin-hot-list">
              {(hotLocations || []).map((loc) => (
                <div className="card admin-location-card" key={loc.id}>
                  <img
                    className="admin-location-image"
                    src={loc.imageUrl || 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&q=80&w=800'}
                    alt={loc.name}
                  />
                  <div style={{ fontWeight: 800 }}>{loc.name}</div>
                  <div className="admin-subtitle" style={{ marginTop: 0 }}>
                    <MapPin size={14} /> {loc.region || loc.address || t('Chưa rõ khu vực', "Region unknown")}
                  </div>
                  <div className="admin-actions" style={{ marginTop: '0.75rem' }}>
                    <button className="btn btn-outline" onClick={() => navigate(`/admin/places/hot/${loc.id}/edit`)}>
                      <Edit3 size={16} />{t(" Sửa", " Edit")}
                    </button>
                    <button className="btn btn-danger" onClick={() => handleRemoveHot(loc.id)}>
                      <Trash2 size={16} />{t(" Xóa", " Remove")}
                    </button>
                  </div>
                </div>
              ))}
              {!loading && !hotLocations.length && (
                <div className="card admin-panel" style={{ padding: '1rem' }}>
                  {t("Chưa có địa điểm hot.", "There are no trending places yet.")}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'all' && (
          <>
            <div className="card admin-panel" style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <Search size={16} />
                <input
                  className="admin-input"
                  placeholder={t("Tìm theo tên, vùng, category...", "Search by name, region, or category…")}
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
                <button className="btn btn-outline" onClick={loadData}>Reload</button>
                <button className="btn btn-primary" onClick={() => navigate('/admin/places/new')}>
                  <Plus size={16} />{t(" Thêm địa điểm", " Add place")}
                </button>
              </div>
            </div>

            <div className="admin-hot-list">
              {filteredAllLocations.map((loc) => (
                <div className="card admin-location-card" key={loc.id}>
                  <img
                    className="admin-location-image"
                    src={loc.imageUrl || 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&q=80&w=800'}
                    alt={loc.name}
                  />
                  <div style={{ fontWeight: 800 }}>{loc.name}</div>
                  <div className="admin-subtitle" style={{ marginTop: 0 }}>
                    <MapPin size={14} /> {loc.region || loc.city || loc.province || t('Chưa rõ khu vực', "Region unknown")}
                  </div>
                  <div className="admin-actions" style={{ marginTop: '0.75rem' }}>
                    <button className="btn btn-outline" onClick={() => navigate(`/admin/places/${loc.id}`)}>
                      <Eye size={16} /> Xem
                    </button>
                    <button className="btn btn-outline" onClick={() => navigate(`/admin/places/${loc.id}/edit`)}>
                      <Edit3 size={16} />{t(" Sửa", " Edit")}
                    </button>
                    <button className="btn btn-outline" onClick={() => handleAddHot(loc.id)} disabled={addingHotId === loc.id || addingHotId === String(loc.id)}>
                      <Plus size={16} />{t(" Thêm", " Add")}
                    </button>
                    <button className="btn btn-danger" onClick={() => handleDeleteLocation(loc.id)}>
                      <Trash2 size={16} />{t(" Xóa", " Delete")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </AdminLayout>
  );
};

export default AdminPlacesList;
