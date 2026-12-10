import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import Layout from '../Components/Layout/Layout';
import TripSetupForm from '../Components/Layout/TripSetupForm';
import { useTrips } from '../context/TripContext';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import { itineraryService } from '../services/itineraryService';
import { locationService } from '../services/locationService';
import { friendService } from '../services/friendService';
import { tripSetupPayload } from '../utils/tripSetup';
import PlannerIntro from '../Components/Layout/PlannerIntro';
import ProfileVisibilityOptions from '../Components/ProfileVisibilityOptions';
import './TripWorkspace.css';

export default function TripPlanner() {
  const navigate = useNavigate();
  const [urlParams] = useSearchParams();
  const { addTrip } = useTrips();
  const [lastSource, setLastSource] = useDraft('planner:manual', 'source', '');
  const source = urlParams.toString() || lastSource;
  const destination = new URLSearchParams(source).get('destination') || '';
  const scope = `planner:manual:${source}`;
  const clearDraft = useClearDraft(scope);
  const [info, setInfo] = useDraft(scope, 'info', { name: '', destination, startDate: '', endDate: '', travelerCount: 1, transportMode: '', preferences: [], profileVisibility: 'private' });
  const [friends, setFriends] = useState([]);
  const [selectedFriendIds, setSelectedFriendIds] = useDraft(scope, 'friendIds', []);
  const [saving, setSaving] = useDraft(scope, 'saving', false);
  const [error, setError] = useState('');

  useEffect(() => { friendService.getFriends().then(setFriends).catch(() => {}); }, []);
  useEffect(() => { if (urlParams.size) setLastSource(urlParams.toString()); }, [urlParams, setLastSource]);

  const startPlanning = async event => {
    event.preventDefault();
    if (saving) return;
    setError('');
    try {
      const payload = tripSetupPayload(info, selectedFriendIds);
      setSaving(true);
      await locationService.ensureDestination(payload.destination);
      const trip = await itineraryService.createManual(payload);
      addTrip(trip);
      clearDraft();
      setLastSource(current => current === source ? '' : current);
      navigate(`/trip/${trip.id}`);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Chưa tạo được kế hoạch. Hãy thử lại.');
    } finally {
      setSaving(false);
    }
  };

  return <Layout><div className="planner-start-layout planner-manual-page">
    <PlannerIntro destination={info.destination} manual />
    <form className="planner-start-form" onSubmit={startPlanning}>
      <header><h2>Bắt đầu hành trình</h2><p>Chọn thông tin chuyến đi trước khi sắp xếp điểm dừng.</p></header>
      <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <TripSetupForm manual info={info} onChange={setInfo} friends={friends} selectedFriendIds={selectedFriendIds} onFriendsChange={setSelectedFriendIds} />
        <label className="trip-setup-field trip-setup-profile-visibility">
          <span>Ai có thể xem trên hồ sơ</span>
          <select value={info.profileVisibility} onChange={event => setInfo(current => ({ ...current, profileVisibility: event.target.value }))}>
            <ProfileVisibilityOptions />
          </select>
          <small>{{
            private: 'Chỉ bạn xem được trên hồ sơ.',
            friend: 'Bạn bè đã kết nối có thể xem trên hồ sơ.',
            public: 'Mọi người có liên kết hồ sơ đều có thể xem.',
          }[info.profileVisibility]}</small>
        </label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <footer><button className="btn btn-primary" disabled={saving}>{saving ? <Loader2 size={17} className="animate-spin" /> : <ArrowRight size={17} />} {saving ? 'Đang tạo bản nháp…' : 'Bắt đầu lập lịch trình'}</button></footer>
    </form>
  </div></Layout>;
}
