import { usePreferences } from '../../context/PreferencesContext';
import { useImperativeHandle, useState } from 'react';
import { Wallet, Plus, Pencil, Users, ReceiptText, Trash2 } from 'lucide-react';
import PlanDialog from './PlanDialog';
import ExpenseDialog from './ExpenseDialog';
import { expenseBalances, planExpenses } from '../../utils/tripExpenses';
import './TripBudget.css';

export default function TripBudget({ plan, onChange, onMembersClick, owner = plan.owner || { id: plan.userId }, currentUserId, dialogRef, children }) {
  const { t, locale } = usePreferences();
  const money = value => `${Number(value).toLocaleString(locale)} ${t('đ', 'VND')}`;
  const [modal, setModal] = useState(null);
  const [editingExpense, setEditingExpense] = useState(null);
  const [settings, setSettings] = useState({ budget: '', travelerCount: 1 });
  const expenses = planExpenses(plan);
  const total = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const remaining = Number(plan.budget || 0) - total;
  const participants = [{ id: String(owner.id || ''), name: owner.name || owner.fullName || t('Chủ kế hoạch', "Itinerary owner") }, ...(plan.collaborators || []).filter(member => member.userId).map(member => ({ id: String(member.userId), name: member.name || member.user?.name || member.user?.fullName || member.email || t('Thành viên', "Member") }))].filter(member => member.id);
  const editable = typeof onChange === 'function';
  const close = () => setModal(null);
  useImperativeHandle(dialogRef, () => ({ openMembers: () => setModal('members') }));
  const saveExpense = expense => {
    onChange('expenses', editingExpense ? expenses.map(item => item.id === expense.id ? expense : item) : [...expenses, expense]);
    close();
  };
  const openExpense = expense => { setEditingExpense(expense || null); setModal('expense'); };
  const openBudget = () => { setSettings({ budget: plan.budget || '', travelerCount: Math.max(Number(plan.travelerCount) || 1, participants.length) }); setModal('budget'); };
  const nameOf = id => participants.find(member => member.id === id)?.name || t('Chưa xác định người trả', "Payer unknown");
  const balances = expenseBalances(expenses);
  return <section className="trip-budget">
    <header className="trip-budget-heading"><h2><Wallet size={23} />{t(" Lập ngân sách", " Trip budget")}</h2>{editable && <button type="button" className="btn btn-primary" onClick={() => openExpense()}><Plus size={17} />{t(" Thêm chi phí", " Add expense")}</button>}</header>
    <div className="trip-budget-summary"><div className="trip-budget-amount"><strong>{money(total)}</strong><span>{t("Tổng chi phí đã nhập", "Total expenses entered")}</span></div><div className="trip-budget-limit"><span>{t("Ngân sách: ", "Budget: ")}{Number(plan.budget) > 0 ? money(plan.budget) : t('Chưa đặt', "Not set")}</span><progress aria-label={t("Chi phí so với ngân sách", "Expenses versus budget")} max={Number(plan.budget) || 1} value={Math.min(total, Number(plan.budget) || 0)} /></div>
      <div className="trip-budget-actions">{editable && <button type="button" onClick={openBudget}><Pencil size={16} />{t(" Chỉnh sửa ngân sách", " Edit budget")}</button>}<button type="button" onClick={() => setModal('balances')}><ReceiptText size={16} />{t(" Số dư nhóm", " Group balances")}</button>{(children || onMembersClick) && <button type="button" onClick={() => children ? setModal('members') : onMembersClick()}><Users size={16} />{t(" Thêm bạn đồng hành", " Add travel companions")}</button>}</div>
      {Number(plan.budget) > 0 && <p className={remaining < 0 ? 'trip-budget-over' : ''}>{remaining < 0 ? t(`Vượt ngân sách ${money(-remaining)}`, `${money(-remaining)} over budget`) : t(`Còn lại ${money(remaining)}`, `${money(remaining)} remaining`)}</p>}
    </div>
    <section className="trip-expense-list"><h3>{t("Chi phí ", "Expenses ")}<span>({expenses.length})</span></h3>{!expenses.length && <p>{t("Bạn chưa thêm bất kỳ chi phí nào.", "You haven’t added any expenses yet.")}</p>}{expenses.map(expense => <article key={expense.id}><ReceiptText size={19} /><div><strong>{expense.title}</strong><small>{nameOf(expense.payerId)}{expense.date ? ` · ${expense.date.split('-').reverse().join('/')}` : ''} · {expense.splitWith.length ? t(`Chia cho ${expense.splitWith.length} người`, `Split among ${expense.splitWith.length} people`) : t('Không chia sẻ', "Not split")}</small></div><strong>{money(expense.amount)}</strong>{editable && <><button type="button" aria-label={t(`Sửa chi phí ${expense.title}`, `Edit expense ${expense.title}`)} onClick={() => openExpense(expense)}><Pencil size={17} /></button><button type="button" aria-label={t(`Xóa chi phí ${expense.title}`, `Delete expense ${expense.title}`)} onClick={() => onChange('expenses', expenses.filter(item => item.id !== expense.id))}><Trash2 size={17} /></button></>}</article>)}</section>
    {modal === 'expense' && <ExpenseDialog expense={editingExpense} participants={participants} currentUserId={String(currentUserId || owner.id)} stops={plan.items || []} onSave={saveExpense} onClose={close} />}
    {modal === 'budget' && <PlanDialog title={t("Chỉnh sửa ngân sách", "Edit budget")} onClose={close}><form onSubmit={event => { event.preventDefault(); onChange('budget', settings.budget); onChange('travelerCount', settings.travelerCount); close(); }}><label>{t("Ngân sách mục tiêu (VNĐ)", "Target budget (VND)")}<input autoFocus required type="number" min={0} max={999999999999} step={1} value={settings.budget} placeholder={t("Nhập ngân sách cả chuyến đi", "Enter the total trip budget")} onChange={event => setSettings({ ...settings, budget: event.target.value })} /></label><label>{t("Số người đi", "Travelers")}<input required type="number" min={Math.max(1, participants.length)} max={10000} step={1} value={settings.travelerCount} onChange={event => setSettings({ ...settings, travelerCount: event.target.value })} /></label><footer><button type="submit" className="btn btn-primary">{t("Lưu", "Save")}</button></footer></form></PlanDialog>}
    {modal === 'members' && <PlanDialog title={t("Bạn cùng lập kế hoạch", "Plan with friends")} onClose={close}>{children}<footer><button type="button" className="btn btn-primary" onClick={close}>Xong</button></footer></PlanDialog>}
    {modal === 'balances' && <PlanDialog title={t("Số dư nhóm", "Group balances")} onClose={close}><div className="trip-expense-balances">{balances.length ? balances.map(balance => <div key={balance.id}><strong>{nameOf(balance.id)}</strong><span>{balance.amount > 0 ? t(`Cần nhận ${money(balance.amount)}`, `To receive ${money(balance.amount)}`) : balance.amount < 0 ? t(`Cần trả ${money(-balance.amount)}`, `To pay ${money(-balance.amount)}`) : t('Đã cân bằng', "Settled")}</span></div>) : <p>{t("Chưa có chi phí được chia sẻ để tính số dư nhóm.", "Add a shared expense to see group balances.")}</p>}<small>{t("Số dư tính từ người trả và những người cùng chia từng khoản chi. Khoản chưa rõ người trả chưa được tính.", "Balances use the payer and the people sharing each expense. Expenses with an unknown payer are excluded.")}</small></div></PlanDialog>}
  </section>;
}
