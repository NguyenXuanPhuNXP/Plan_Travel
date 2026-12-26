import { useEffect, useState } from 'react';
import { usePreferences } from '../context/PreferencesContext';
import { locationService } from '../services/locationService';

export default function LocationReviewForm({ locationId }) {
  const { t } = usePreferences();
  const [opened, setOpened] = useState(false);
  const [review, setReview] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    locationService.getMyReview(locationId, controller.signal).then(result => {
      if (!controller.signal.aborted) setReview(result ?? { rating: '', content: '' });
    }).catch(() => {
      if (!controller.signal.aborted) setLoadFailed(true);
    });
    return () => controller.abort();
  }, [opened, locationId, attempt]);

  async function save(event) {
    event.preventDefault();
    if (busy || !review.content.trim()) return;
    setBusy(true);
    setStatus(null);
    try {
      setReview(await locationService.saveMyReview(locationId, review));
      setStatus('saved');
    } catch {
      setStatus('failed');
    } finally {
      setBusy(false);
    }
  }

  return <details className="explore-review" onToggle={event => {
    if (event.currentTarget.open) setOpened(true);
  }}>
    <summary>{t('Đánh giá địa điểm', 'Review this place')}</summary>
    {loadFailed ? <p role="alert">{t('Không thể tải đánh giá.', 'Could not load your review.')} <button type="button" className="btn btn-outline" onClick={() => {
      setLoadFailed(false);
      setAttempt(value => value + 1);
    }}>{t('Thử lại', 'Try again')}</button></p>
      : !review ? <p role="status">{t('Đang tải đánh giá…', 'Loading your review…')}</p>
        : <form onSubmit={save}>
          <label>{t('Số sao', 'Rating')}
            <select required value={review.rating} disabled={busy}
              onChange={event => { setStatus(null); setReview({ ...review, rating: event.target.value }); }}>
              <option value="">{t('Chọn số sao', 'Select a rating')}</option>
              {[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{t(`${value} sao`, `${value}/5`)}</option>)}
            </select>
          </label>
          <label>{t('Nhận xét', 'Review')}
            <textarea rows={3} required maxLength={5000} value={review.content ?? ''} disabled={busy}
              onChange={event => { setStatus(null); setReview({ ...review, content: event.target.value }); }} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || !review.rating || !review.content?.trim()}>
            {busy ? t('Đang lưu…', 'Saving…') : t('Lưu đánh giá', 'Save review')}
          </button>
          {status === 'saved' && <p role="status">{t('Đã lưu đánh giá.', 'Review saved.')}</p>}
          {status === 'failed' && <p role="alert">{t('Không thể lưu đánh giá. Hãy thử lại.', 'Could not save your review. Try again.')}</p>}
        </form>}
  </details>;
}
