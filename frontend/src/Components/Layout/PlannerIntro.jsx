import { usePreferences } from '../../context/PreferencesContext';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { DESTINATION_PLACEHOLDER, destinationImage, handleImageError } from '../../utils/destinationImages';
import './PlannerIntro.css';

export default function PlannerIntro({ destination, manual = false }) {
  const { t } = usePreferences();
  const chosenImage = destinationImage(destination);
  const image = chosenImage === DESTINATION_PLACEHOLDER ? destinationImage('Hạ Long') : chosenImage;
  const caption = chosenImage === DESTINATION_PLACEHOLDER ? t('Vịnh Hạ Long', 'Hạ Long Bay') : destination;
  return <aside className="planner-intro">
    <h1>{t("Chuyến đi,", "Your trip,")}<br />{t("theo cách bạn.", "your way.")}</h1>
    <p>{manual ? t('Tự chọn từng điểm dừng, sắp xếp lịch trình và cùng bạn bè chuẩn bị cho chuyến đi.', "Pick your stops, arrange an itinerary, and get ready to go with friends.") : t('Kể cho PlanTravel nơi bạn muốn đến. AI gợi ý hành trình, bạn quyết định những trải nghiệm của mình.', "Tell PlanTravel where you want to go. AI suggests an itinerary and you pick what to do.")}</p>
    <figure><img src={image} alt={t(`Khung cảnh ${caption}`, `View of ${caption}`)} width="960" height="720" onError={handleImageError} /><figcaption><MapPin size={16} />{t(" Cảm hứng từ ", " Inspired by ")}{caption}{t(", Việt Nam", ", Vietnam")}</figcaption></figure>
    <Link className="planner-explore-link" to="/explore">{t("Tìm cảm hứng từ những điểm đến", "Explore destinations for ideas")}</Link>
  </aside>;
}
