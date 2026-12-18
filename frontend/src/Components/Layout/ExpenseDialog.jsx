import { usePreferences } from '../../context/PreferencesContext';
import { useState } from 'react';
import { Plane, BedDouble, Car, TrainFront, Utensils, Wine, Landmark, Ticket, ShoppingBag, Fuel, ShoppingCart, ReceiptText, ChevronRight, MapPin } from 'lucide-react';
import PlanDialog from './PlanDialog';
import { EXPENSE_CATEGORIES } from '../../utils/tripExpenses';

const ICONS = [Plane, BedDouble, Car, TrainFront, Utensils, Wine, Landmark, Ticket, ShoppingBag, Fuel, ShoppingCart, ReceiptText];

export default function ExpenseDialog({ expense, participants, currentUserId, stops = [], onSave, onClose }) {
  const { t } = usePreferences();
  const [form, setForm] = useState(expense || { id: crypto.randomUUID(), amount: '', title: '', category: '', payerId: currentUserId || participants[0]?.id || '', splitWith: [], date: '' });
  const [choosing, setChoosing] = useState(false);
  const [sharing, setSharing] = useState(expense?.splitWith.length ? 'custom' : 'none');
  const [error, setError] = useState('');
  const change = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const submit = event => {
    event.preventDefault();
    if (!Number.isSafeInteger(Number(form.amount)) || Number(form.amount) <= 0 || Number(form.amount) > 999999999999) { setError(t('Nhập số tiền nguyên dương bằng VNĐ.', "Enter a positive whole number in VND.")); return; }
    if (!form.category || !form.title.trim()) { setError(t('Hãy chọn mục hoặc danh mục cho khoản chi.', "Choose a stop or an expense category.")); return; }
    const splitWith = sharing === 'group' ? participants.map(member => member.id) : sharing === 'custom' ? form.splitWith : [];
    if (sharing !== 'none' && !splitWith.length) { setError(t('Hãy chọn ít nhất một người cùng chia.', "Choose at least one person to split the expense with.")); return; }
    onSave({ ...form, title: form.title.trim(), amount: Number(form.amount), payerId: form.payerId || null, splitWith });
  };
  return <PlanDialog title={choosing ? t('Chọn mục', "Select an item") : expense ? t('Sửa chi phí', "Edit expense") : t('Thêm chi phí', "Add expense")} onClose={onClose} onBack={choosing ? () => setChoosing(false) : undefined}>
    {choosing ? <div className="expense-picker"><h3>{t("Chọn từ kế hoạch chuyến đi", "Choose from your itinerary")}</h3>{stops.length ? <div className="expense-stop-list">{stops.map((stop, index) => { const name = stop.customName || stop.location?.name || stop.displayName; return name ? <button type="button" key={stop.id || stop.key || index} onClick={() => { setForm(previous => ({ ...previous, title: name, category: 'activities' })); setChoosing(false); }}><MapPin size={17} />{name}</button> : null; })}</div> : <p>{t("Bạn chưa thêm bất kỳ địa điểm nào", "You haven’t added any places yet")}</p>}
      <hr /><h3>{t("Hoặc chọn từ một danh mục", "Or select a category")}</h3><div className="expense-category-grid">{EXPENSE_CATEGORIES.map(([value, label], index) => { const Icon = ICONS[index]; return <button type="button" key={value} onClick={() => { setForm(previous => ({ ...previous, category: value, title: label })); setChoosing(false); }}><Icon size={22} /><span>{label}</span></button>; })}</div>
    </div> : <form onSubmit={submit}>
      <label className="expense-amount"><span>₫</span><input autoFocus aria-label={t("Số tiền chi phí", "Expense amount")} type="number" min={1} max={999999999999} step={1} required placeholder="0" value={form.amount} onChange={event => change('amount', event.target.value)} /></label>
      <button type="button" className="expense-dialog-row" onClick={() => setChoosing(true)}><ReceiptText size={20} /><span>{form.category ? EXPENSE_CATEGORIES.find(([key]) => key === form.category)?.[1] : t('Chọn mục', "Select an item")}</span><ChevronRight size={20} /></button>
      {form.category && <label className="expense-title">{t("Tên khoản chi", "Expense name")}<input aria-label={t("Tên khoản chi", "Expense name")} required maxLength={255} value={form.title} onChange={event => change('title', event.target.value)} /></label>}
      <label className="expense-dialog-row"><strong>{t("Người trả", "Paid by")}</strong><select aria-label={t("Người trả", "Paid by")} required value={form.payerId || ''} onChange={event => change('payerId', event.target.value)}><option value="" disabled>{t("Chọn người trả", "Choose who paid")}</option>{participants.map(member => <option key={member.id} value={member.id}>{member.id === currentUserId ? t(`Bạn (${member.name})`, `You (${member.name})`) : member.name}</option>)}</select></label>
      <label className="expense-dialog-row"><strong>{t("Chia sẻ", "Split expense")}</strong><select aria-label={t("Chia sẻ chi phí", "Split expense")} value={sharing} onChange={event => setSharing(event.target.value)}><option value="none">{t("Không chia sẻ", "Don’t split")}</option><option value="group">{t("Chia đều cả nhóm", "Split evenly among the group")}</option><option value="custom">{t("Chọn người cùng chia", "Choose who to split with")}</option></select></label>
      {sharing === 'custom' && <div className="expense-share-members">{participants.map(member => <label key={member.id}><input type="checkbox" checked={form.splitWith.includes(member.id)} onChange={event => change('splitWith', event.target.checked ? [...form.splitWith, member.id] : form.splitWith.filter(id => id !== member.id))} />{member.name}</label>)}</div>}
      <label className="expense-date">{t("Ngày ", "Date ")}<span>{t("(tùy chọn)", "(optional)")}</span><input aria-label={t("Ngày chi phí", "Expense date")} type="date" value={form.date} onChange={event => change('date', event.target.value)} /></label>
      {error && <p role="alert" className="plan-dialog-error">{error}</p>}
      <footer><button type="submit" className="btn btn-primary">{t("Lưu", "Save")}</button></footer><p className="expense-draft-hint">{t("Khoản chi được thêm vào bản nháp. Lưu kế hoạch để giữ thay đổi.", "The expense is added to your draft. Save the itinerary to keep your changes.")}</p>
    </form>}
  </PlanDialog>;
}
