import { usePreferences } from '../context/PreferencesContext';
export default function ProfileVisibilityOptions() {
  const { t } = usePreferences();
  return <>
    <option value="private">{t("Riêng tư", "Private")}</option>
    <option value="friend">{t("Bạn bè", "Friends")}</option>
    <option value="public">{t("Công khai", "Public")}</option>
  </>;
}
