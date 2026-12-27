import { usePreferences } from '../context/PreferencesContext';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminLayout from '../Components/AdminLayout/AdminLayout';
import { adminService } from '../services/adminService';
import { toast } from '../services/toast';
import { UserCheck, UserX, History } from 'lucide-react';
import './Admin.css';

const AdminUsers = () => {
  const { t } = usePreferences();
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    adminService.getUsers().then(setUsers).catch(console.error);
  }, []);

  const visibleUsers = useMemo(
    () => users.filter((u) => String(u.role).toLowerCase() !== 'admin'),
    [users]
  );

  const updateUser = async (id, data) => {
    setUpdating(true);
    try {
      const updated = await adminService.updateUser(id, data);
      setUsers((prev) => prev.map((u) => String(u.id) === String(id) ? { ...u, ...updated } : u));
      if (data.role === 'user') toast.success(t('Đã gỡ quyền Business.', 'Business role removed.'));
    } catch (error) {
      toast.error(error.response?.data?.message || t('Không cập nhật được tài khoản.', 'Could not update the account.'));
    } finally {
      setUpdating(false);
    }
  };

  const revokeBusiness = (user) => {
    const reason = window.prompt(t(
      `Gỡ quyền Business của ${user.fullName || user.email}? Quyền quản lý các cơ sở cũng sẽ bị đình chỉ. Nhập lý do để xác nhận.`,
      `Remove the Business role from ${user.fullName || user.email}? This also suspends their access to managed businesses. Enter a reason to confirm.`
    ))?.trim();
    if (reason) void updateUser(user.id, { role: 'user', reason });
  };

  const openActivity = (user) => {
    navigate(`/admin/users/${user.id}/activity`);
  };

  return (
    <AdminLayout>
      <div className="admin-container">
        <div className="admin-header">
          <div>
            <h1 className="admin-title">{t("Quản lý User", "Manage users")}</h1>
          </div>
        </div>

        <div className="card admin-panel">
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>{t("Trạng thái", "Status")}</th>
                  <th>{t("Số plan", "Itineraries")}</th>
                  <th>{t("Thao tác", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.fullName}</strong>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>{user.email}</div>
                    </td>
                    <td>
                      <span className="admin-badge info">{user.role === 'business' ? 'Business' : t('Người dùng', 'User')}</span>
                    </td>
                    <td>
                      <span className={`admin-badge ${user.isActive ? 'ok' : 'warn'}`}>
                        {user.isActive ? <UserCheck size={13} /> : <UserX size={13} />}
                        {user.isActive ? t('Đang mở', "Active") : t('Đã khóa', "Locked")}
                      </span>
                    </td>
                    <td>{user.planCount}</td>
                    <td>
                      <div className="admin-actions">
                        {user.role === 'business' && <button type="button" className="btn btn-outline" disabled={updating} onClick={() => revokeBusiness(user)}>
                          {t('Gỡ quyền Business', 'Remove Business role')}
                        </button>}
                        <button className="btn btn-outline" disabled={updating} onClick={() => updateUser(user.id, { isActive: !user.isActive })}>
                          {user.isActive ? t('Khóa', "Lock") : t('Mở khóa', "Unlock")}
                        </button>
                        <button className="btn btn-outline" onClick={() => openActivity(user)}>
                          <History size={16} />{t(" Lịch sử", " Activity")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {visibleUsers.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      {t("Không có user thường để hiển thị.", "No traveler accounts to show.")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
};

export default AdminUsers;
