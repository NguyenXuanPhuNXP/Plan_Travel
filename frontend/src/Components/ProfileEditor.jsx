import { useState } from 'react';
import { Camera } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import '../pages/Profile.css';

const AVATAR_OPTIONS = [
  ['/avatars/traveler.svg', 'Khách du lịch', 'Traveler'],
  ['/avatars/coast.svg', 'Biển', 'Coast'],
  ['/avatars/mountain.svg', 'Núi', 'Mountains'],
];
const defaultAvatar = AVATAR_OPTIONS[0][0];
const avatarOf = user => user.avatarUrl || user.avatar || defaultAvatar;

export function AccountAvatar({ user, src, alt = '' }) {
  return <img src={src ?? avatarOf(user)} alt={alt} onError={event => {
    if (!event.currentTarget.src.endsWith(defaultAvatar)) event.currentTarget.src = defaultAvatar;
  }} />;
}

export default function ProfileEditor({ user, onSave }) {
  const { t } = usePreferences();
  const scope = 'settings:profile';
  const clearDraft = useClearDraft(scope);
  const [draft, setDraft] = useDraft(scope, 'form', {
    fullName: user.fullName || user.name || '', email: user.email || '', phone: user.phone || '', avatarUrl: avatarOf(user),
  });
  const [saving, setSaving] = useDraft(scope, 'saving', false);
  const [reading, setReading] = useDraft(scope, 'reading', false);
  const [error, setError] = useState('');
  const busy = saving || reading;
  const change = (key, value) => setDraft(current => ({ ...current, [key]: value }));

  function loadAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(t('Hãy chọn một tệp hình ảnh.', 'Choose an image file.'));
      return;
    }
    setReading(true);
    setError('');
    const reader = new FileReader();
    reader.onload = () => change('avatarUrl', String(reader.result));
    reader.onerror = () => setError(t('Không thể đọc ảnh. Hãy chọn lại tệp.', 'Could not read this image. Choose another file.'));
    reader.onloadend = () => setReading(false);
    reader.readAsDataURL(file);
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
      clearDraft();
    } catch (failure) {
      setError(failure.response?.data?.message || t('Không thể lưu hồ sơ. Vui lòng thử lại.', 'Could not save your profile. Try again.'));
    } finally {
      setSaving(false);
    }
  }

  return <form className="profile-edit-form" onSubmit={save}>
    {error && <p role="alert" className="profile-error">{error}</p>}
    <fieldset disabled={busy}>
      <div className="profile-editor-fields">
        <label>{t('Tên hiển thị', 'Display name')}<input name="name" autoComplete="name" required value={draft.fullName} onChange={event => change('fullName', event.target.value)} /></label>
        <label>{t('Email liên hệ', 'Contact email')}<input type="email" name="email" autoComplete="email" required value={draft.email} onChange={event => change('email', event.target.value)} /></label>
        <label>{t('Số điện thoại', 'Phone number')}<input type="tel" name="tel" autoComplete="tel" maxLength={20} value={draft.phone} onChange={event => change('phone', event.target.value)} /></label>
      </div>
      <div className="profile-editor-photo">
        <div className="profile-edit-avatar">
          <AccountAvatar src={draft.avatarUrl} alt={t('Xem trước ảnh đại diện', 'Avatar preview')} />
          <label className="profile-avatar-upload">
            <span><Camera size={16} aria-hidden="true" />{t('Đổi ảnh đại diện', 'Change profile picture')}</span>
            <input type="file" accept="image/*" onChange={loadAvatar} />
          </label>
        </div>
        <div className="profile-avatar-options" role="group" aria-label={t('Ảnh đại diện có sẵn', 'Available avatars')}>
          {AVATAR_OPTIONS.map(([avatar, vi, en]) => <button type="button" key={avatar} className="profile-avatar-option" aria-label={t(vi, en)} aria-pressed={draft.avatarUrl === avatar} onClick={() => change('avatarUrl', avatar)}><img src={avatar} alt="" /></button>)}
        </div>
      </div>
    </fieldset>
    {reading && <p role="status">{t('Đang đọc ảnh…', 'Reading image…')}</p>}
    <footer>
      <button type="submit" className="btn btn-primary" disabled={busy}>{saving ? t('Đang lưu…', 'Saving…') : t('Lưu thay đổi', 'Save changes')}</button>
    </footer>
  </form>;

}
