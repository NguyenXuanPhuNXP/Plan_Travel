import { usePreferences } from '../../context/PreferencesContext';
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import './FriendModal.css';
import './PackingDraftPicker.css';

export default function PackingDraftPicker({ catalog, selected, onAdd, onRemove, onClose }) {
  const { t } = usePreferences();
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const selectedByName = new Map(selected.map(item => [(item.itemName || item.name || '').trim().toLowerCase(), item]));
  const submit = event => {
    event.preventDefault();
    if (!name.trim()) return;
    onAdd({ itemName: name.trim(), quantity: Math.max(1, Number(quantity) || 1), category: 'other' });
    setName(''); setQuantity(1);
  };
  return <div className="friend-modal-overlay" onClick={onClose}><div className="friend-modal-card packing-draft-picker" role="dialog" aria-modal="true" aria-label={t("Thêm đồ mang theo", "Add packing items")} onClick={event => event.stopPropagation()}>
    <div className="friend-modal-header"><h2 className="friend-modal-title">{t("Thêm đồ mang theo", "Add packing items")}</h2><button type="button" className="friend-modal-close" aria-label={t("Đóng", "Close")} onClick={onClose}><X size={20} /></button></div>
    <div className="friend-modal-body">
      <p className="trip-details-timeline-subtitle">{t("Đồ được thêm vào bản nháp. Bấm lưu kế hoạch để giữ thay đổi.", "Items are added to your draft. Save the itinerary to keep your changes.")}</p>
      <form onSubmit={submit} className="trip-draft-packing-form"><input aria-label={t("Tên đồ riêng", "Custom item name")} placeholder={t("Tên đồ dùng riêng…", "Enter a custom item…")} value={name} onChange={event => setName(event.target.value)} maxLength={200} required /><input aria-label={t("Số lượng đồ riêng", "Custom item quantity")} type="number" min={1} max={10000} value={quantity} onChange={event => setQuantity(event.target.value)} required /><button className="btn btn-primary" type="submit"><Plus size={16} />{t(" Thêm", " Add")}</button></form>
      <input className="friend-search-input" aria-label={t("Tìm đồ trong danh mục", "Search packing templates")} placeholder={t("Tìm vật dụng trong danh mục…", "Find an item in the templates…")} value={search} onChange={event => setSearch(event.target.value)} />
      <div className="trip-draft-packing-catalog">{catalog.filter(item => item.name.toLowerCase().includes(search.trim().toLowerCase())).map(item => {
        const selectedItem = selectedByName.get(item.name.trim().toLowerCase());
        return <div className="friend-item" key={item.id}><span>{item.name}</span><button type="button" className="btn btn-outline" aria-pressed={!!selectedItem} title={selectedItem ? t('Bấm để bỏ vật dụng này', "Remove this item") : t('Thêm vật dụng', "Add item")} onClick={() => selectedItem ? onRemove(selectedItem.id || selectedItem.key) : onAdd(item)}>{selectedItem ? t('Đã thêm', "Added") : t('Thêm', "Add")}</button></div>;
      })}</div>
    </div>
  </div></div>;
}
