import { usePreferences } from '../context/PreferencesContext';
/* eslint-disable react-refresh/only-export-components, react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../services/apiClient';

export const typeLabels = { food: 'Ăn uống', stay: 'Lưu trú', activity: 'Tham quan / giải trí' };
export const errorText = error => error.response?.data?.message || error.message || 'Không thể tải dữ liệu. Hãy thử lại.';

export function useBusinessSelection({ loadDashboard = false, from, to } = {}) {
  const [params, setParams] = useSearchParams();
  const [businesses, setBusinesses] = useState([]);
  const [activePlan, setActivePlan] = useState(null);
  const [businessId, setBusinessId] = useState(params.get('businessId') || '');
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get('/business/mine').then(({ data }) => {
      if (!active) return;
      const list = data.businesses || [];
      setBusinesses(list);
      setActivePlan(data.activePlan ?? null);
      const requested = params.get('businessId');
      const valid = list.some(item => String(item.id) === String(requested));
      const next = valid ? String(requested) : (list[0] ? String(list[0].id) : '');
      setBusinessId(next);
      if (next !== requested) setParams(current => { current.set('businessId', next); return current; }, { replace: true });
    }).catch(error => active && setError(errorText(error))).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [params, setParams, attempt]);
  const selectBusiness = useCallback(id => {
    const next = businesses.find(item => String(item.id) === String(id));
    if (!next) return;
    setBusinessId(String(next.id));
    setParams(current => { current.set('businessId', String(next.id)); return current; });
  }, [businesses, setParams]);
  useEffect(() => {
    if (!loadDashboard || !businessId) { setDashboard(null); return undefined; }
    const id = ++request.current;
    setDashboard(null);
    setLoading(true);
    api.get(`/business/${businessId}/dashboard`, { params: { from: from || undefined, to: to || undefined } }).then(({ data }) => {
      if (id === request.current) setDashboard(data);
    }).catch(error => { if (id === request.current) setError(errorText(error)); }).finally(() => { if (id === request.current) setLoading(false); });
    return () => { if (id === request.current) request.current += 1; };
  }, [businessId, from, to, loadDashboard, attempt]);
  const retry = () => {
    setError('');
    setAttempt(value => value + 1);
  };
  const selected = useMemo(() => businesses.find(item => String(item.id) === String(businessId)) || null, [businesses, businessId]);
  return { businesses, businessId, selected, activePlan, dashboard, loading, error, setError, retry, selectBusiness };
}

export function BusinessHeader({ title, description, businesses, businessId, onBusinessChange, actions }) {
  const { t } = usePreferences();
  return <header className="business-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div><div className="business-heading-actions"><label className="business-inline-select"><span>{t("Cơ sở", "Business")}</span><select aria-label={t("Chọn cơ sở", "Select a business")} value={businessId} onChange={event => onBusinessChange(event.target.value)}><option value="">{t("Chọn cơ sở", "Select a business")}</option>{businesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>{actions}</div></header>;
}

export function BusinessTimeFilter({ from, to, onRange }) {
  const { t } = usePreferences();
  const setQuick = days => { const end = new Date(); const start = new Date(end); start.setDate(end.getDate() - days + 1); onRange(start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)); };
  const month = () => { const now = new Date(); onRange(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10), now.toISOString().slice(0, 10)); };
  return <div className="business-filter-bar" aria-label={t("Bộ lọc thời gian", "Date filters")}><span>{t("Khoảng thời gian", "Date range")}</span><button type="button" className={!from && !to ? 'is-active' : ''} onClick={() => onRange('', '')}>{t("Tất cả", "All")}</button><button type="button" onClick={() => setQuick(7)}>{t("7 ngày", "7 days")}</button><button type="button" onClick={() => setQuick(30)}>{t("30 ngày", "30 days")}</button><button type="button" onClick={month}>{t("Tháng này", "This month")}</button><label>{t("Từ ", "From ")}<input type="date" value={from} onChange={event => onRange(event.target.value, to)} /></label><label>{t("Đến ", "To ")}<input type="date" value={to} onChange={event => onRange(from, event.target.value)} /></label></div>;
}

export function EmptyState({ title, children }) {
  const { t } = usePreferences();
  return <div className="business-empty"><strong>{title ?? t('Chưa có dữ liệu', 'No data')}</strong>{children && <p>{children}</p>}</div>;
}

const chartSeries = [
  { key: 'itineraryCount', vi: 'Lịch trình', en: 'Itineraries', tone: 'itinerary' },
  { key: 'checkinCount', vi: 'Check-in', en: 'Check-ins', tone: 'checkin' },
  { key: 'reviewCount', vi: 'Đánh giá', en: 'Reviews', tone: 'review' },
];

export function BusinessChart({ rows }) {
  const { t } = usePreferences();
  const maxValue = rows.reduce(
    (max, row) => Math.max(max, ...chartSeries.map(({ key }) => row[key] ?? 0)),
    1,
  );

  return (
    <>
      <ul className="business-chart-legend business-legend" aria-label={t("Chú giải biểu đồ", "Chart legend")}>
        {chartSeries.map(({ key, vi, en, tone }) => (
          <li key={key}><i className={tone} aria-hidden="true" />{t(vi, en)}</li>
        ))}
      </ul>
      <div className="business-chart" role="list" aria-label={t("Hoạt động theo ngày", "Daily activity")}>
        {rows.map(row => (
          <div
            className="business-chart-column"
            key={row.date}
            role="listitem"
            aria-label={`${row.date}: ${chartSeries.map(({ key, vi, en }) => `${t(vi, en)} ${row[key] ?? 0}`).join(', ')}`}
          >
            <div className="business-chart-bars" aria-hidden="true">
              {chartSeries.map(({ key, label, tone }) => (
                <i key={key} className={tone} style={{ height: `${((row[key] ?? 0) / maxValue) * 100}%` }} title={`${label}: ${row[key] ?? 0}`} />
              ))}
            </div>
            <small>{row.date.slice(5)}</small>
          </div>
        ))}
      </div>
    </>
  );
}
