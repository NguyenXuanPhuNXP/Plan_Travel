import { usePreferences } from '../../context/PreferencesContext';
import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { X, Search, UserPlus, Users, Check, Trash2, UserCheck, UserRoundX, Loader2 } from 'lucide-react';
import { friendService } from '../../services/friendService';
import { useNotifications } from '../../context/NotificationContext';
import './FriendModal.css';

const defaultAvatar = '/avatars/traveler.svg';

function FriendProfileLink({ person, description, onClose }) {
  const { t } = usePreferences();
  const name = person.name || person.fullName;
  return <Link className="friend-item-info friend-profile-link" to={`/profile/${person.id}`} onClick={onClose} aria-label={t(`Xem hồ sơ ${name}`, `View ${name}’s profile`)}>
    <img src={person.avatar || person.avatarUrl || defaultAvatar} alt="" className="friend-avatar"
      onError={event => { if (!event.currentTarget.src.endsWith(defaultAvatar)) event.currentTarget.src = defaultAvatar; }} />
    <div>
      <div className="friend-name">{name}</div>
      <div className="friend-email">{description || person.email}</div>
    </div>
  </Link>;
}

const FriendModal = ({ isOpen, onClose }) => {
  const { t } = usePreferences();
  const [activeTab, setActiveTab] = useState('friends'); // friends, add, requests
  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isSearchingUser, setIsSearchingUser] = useState(false);
  const [cancelingUser, setCancelingUser] = useState(null);
  const { pushNotification } = useNotifications();

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [friendsData, notifData] = await Promise.all([
        friendService.getFriends(),
        friendService.getNotifications()
      ]);
      setFriends(friendsData || []);
      setRequests(notifData?.friendRequests || []);
    } catch (error) {
      console.error("Lỗi khi tải danh sách bạn bè:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === 'add') {
      const trimmed = searchQuery.trim();
      setIsSearchingUser(true);
      let active = true;
      const timer = setTimeout(async () => {
        try {
          const res = await friendService.searchUsers(trimmed);
          if (active) {
            const results = res || [];
            setSearchResults(trimmed ? results : results.filter(user => !user.isFriend && user.requestStatus !== 'received'));
          }
        } catch (error) {
          console.error("Lỗi tìm kiếm user:", error);
          if (active) setSearchResults([]);
        } finally {
          if (active) setIsSearchingUser(false);
        }
      }, trimmed ? 300 : 0);

      return () => { active = false; clearTimeout(timer); };
    }
  }, [searchQuery, activeTab, isOpen]);

  const handleAddFriend = async (userId, name) => {
    try {
      const result = await friendService.sendFriendRequest(userId);
      if (Array.isArray(result)) {
        setFriends(result);
        setRequests(prev => prev.filter(request => String(request.id) !== String(userId)));
        setSearchResults(prev => prev.map(u => String(u.id) === String(userId) ? { ...u, isFriend: true, requestStatus: 'accepted' } : u));
        return;
      }
      pushNotification({ id: `add_${userId}`, title: t("Thành công", "Success"), message: t(`Đã gửi lời mời kết bạn đến ${name}`, `Friend request sent to ${name}`) }, true, 'success');
      // Update local state
      setSearchResults(prev => prev.map(u => String(u.id) === String(userId) ? { ...u, requestStatus: 'sent' } : u));
    } catch (error) {
      pushNotification({ id: `err_${userId}`, title: t("Lỗi", "Error"), message: error.response?.data?.message || t("Không thể gửi lời mời.", "Could not send the request.") }, true, 'error');
    }
  };

  const handleCancelRequest = async userId => {
    if (cancelingUser !== null) return;
    setCancelingUser(userId);
    try {
      const { requestStatus } = await friendService.cancelFriendRequest(userId);
      setSearchResults(prev => prev.map(user => String(user.id) === String(userId)
        ? { ...user, requestStatus, isFriend: requestStatus === 'accepted' } : user));
      if (requestStatus != null) loadData();
    } catch (error) {
      pushNotification({ id: `cancel_err_${userId}`, title: t('Lỗi', 'Error'), message: error.response?.data?.message || t('Không thể hủy lời mời.', 'Could not cancel the request.') }, true, 'error');
    } finally {
      setCancelingUser(null);
    }
  };

  const handleAcceptRequest = async (userId, name) => {
    try {
      await friendService.acceptFriendRequest(userId);
      pushNotification({ id: `acc_${userId}`, title: t("Thành công", "Success"), message: t(`Đã chấp nhận kết bạn với ${name}`, `You and ${name} are now friends`) }, true, 'success');
      loadData();
      setSearchResults(prev => prev.map(u => String(u.id) === String(userId) ? { ...u, isFriend: true, requestStatus: 'accepted' } : u));
    } catch (_error) {
      pushNotification({ id: `err_${userId}`, title: t("Lỗi", "Error"), message: t("Lỗi khi chấp nhận.", "Could not accept the request.") }, true, 'error');
    }
  };

  const handleRejectRequest = async (userId) => {
    try {
      await friendService.rejectFriendRequest(userId);
      loadData();
      setSearchResults(prev => prev.map(u => String(u.id) === String(userId) ? { ...u, requestStatus: null } : u));
    } catch (error) {
      console.error(error);
    }
  };

  const handleRemoveFriend = async (userId) => {
    if (window.confirm(t("Bạn có chắc muốn hủy kết bạn?", "Remove this friend?"))) {
      try {
        await friendService.removeFriend(userId);
        loadData();
        setSearchResults(prev => prev.map(u => String(u.id) === String(userId) ? { ...u, isFriend: false, requestStatus: null } : u));
      } catch (error) {
        console.error(error);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="friend-modal-overlay">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="friend-modal-card"
      >
        <div className="friend-modal-header">
          <h2 className="friend-modal-title"><Users size={20} />{t(" Bạn bè", " Friends")}</h2>
          <button onClick={onClose} className="friend-modal-close"><X size={20} /></button>
        </div>

        <div className="friend-modal-body">
          <div className="friend-tabs">
            <button className={`friend-tab ${activeTab === 'friends' ? 'active' : ''}`} onClick={() => setActiveTab('friends')}>
              {t("Danh sách", "Friends")}
            </button>
            <button className={`friend-tab ${activeTab === 'requests' ? 'active' : ''}`} onClick={() => setActiveTab('requests')}>
              {t("Lời mời ", "Requests ")}{requests.length > 0 && <span className="friend-badge">{requests.length}</span>}
            </button>
            <button className={`friend-tab ${activeTab === 'add' ? 'active' : ''}`} onClick={() => setActiveTab('add')}>
              {t("Tìm bạn", "Find friends")}
            </button>
          </div>

          {activeTab === 'friends' && (
            <div className="friend-list">
              {loading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-muted)', padding: '1rem' }}>
                  <Loader2 size={16} className="animate-spin" />
                  <span>{t("Đang tải danh sách bạn bè...", "Loading friends…")}</span>
                </div>
              ) : friends.length === 0 ? (
                <p style={{color: 'var(--text-muted)', padding: '1rem 0'}}>{t("Bạn chưa có người bạn nào. Hãy chuyển sang tab \"Tìm bạn\" để kết nối!", "You haven’t added friends yet. Open “Find friends” to connect.")}</p>
              ) : (
                friends.map(friend => (
                  <div key={friend.id} className="friend-item">
                    <FriendProfileLink person={friend} onClose={onClose} />
                    <div className="friend-actions">
                      <button className="btn btn-outline friend-btn" onClick={() => handleRemoveFriend(friend.id)} title={t("Hủy kết bạn", "Remove friend")}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'requests' && (
            <div className="friend-list">
              {requests.length === 0 ? (
                <p style={{color: 'var(--text-muted)', padding: '1rem 0'}}>{t("Không có lời mời nào.", "No requests.")}</p>
              ) : (
                requests.map(req => (
                  <div key={req.id} className="friend-item">
                    <FriendProfileLink person={req.user} description={t("Đã gửi lời mời cho bạn", "Sent you a friend request")} onClose={onClose} />
                    <div className="friend-actions">
                      <button className="btn btn-primary friend-btn" onClick={() => handleAcceptRequest(req.id, req.user.name || req.user.fullName)}>
                        <Check size={16} />{t(" Đồng ý", " Accept")}
                      </button>
                      <button className="btn btn-outline friend-btn" onClick={() => handleRejectRequest(req.id)}>
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'add' && (
            <>
              <div className="friend-search-container">
                <Search size={18} className="friend-search-icon" />
                <input
                  type="text"
                  aria-label={t("Tìm theo email hoặc tên", "Find by email or name")}
                  placeholder={t("Nhập email hoặc tên người dùng...", "Enter an email address or name…")}
                  className="friend-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '0.5rem 0.25rem 0.25rem' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
                  {searchQuery.trim() ? t(`KẾT QUẢ TÌM KIẾM (${searchResults.length})`, `Search results (${searchResults.length})`) : t(`GỢI Ý TÀI KHOẢN (${searchResults.length})`, `Suggested accounts (${searchResults.length})`)}
                </span>
              </div>

              <div className="friend-list">
                {isSearchingUser ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-muted)', padding: '1rem' }}>
                    <Loader2 size={16} className="animate-spin" />
                    <span>{t("Đang tìm kiếm...", "Searching…")}</span>
                  </div>
                ) : searchResults.length === 0 && searchQuery.trim().length >= 1 ? (
                  <p style={{color: 'var(--text-muted)', padding: '1rem 0'}}>{t("Không tìm thấy người dùng phù hợp với \"", "No users found matching \"")}{searchQuery.trim()}".</p>
                ) : searchResults.length === 0 ? (
                  <p style={{color: 'var(--text-muted)', padding: '1rem 0', fontSize: '0.9rem'}}>{t("Chưa có người dùng nào khác trong hệ thống.", "There are no other users yet.")}</p>
                ) : (
                  searchResults.map(user => (
                    <div key={user.id} className="friend-item">
                      <FriendProfileLink person={user} onClose={onClose} />
                      <div className="friend-actions">
                        {user.isFriend ? (
                          <span className="friend-email" style={{color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem'}}>
                            <UserCheck size={16}/>{t(" Bạn bè", " Friends")}
                          </span>
                        ) : user.requestStatus === 'sent' ? (
                          <button type="button" className="btn btn-outline friend-btn" disabled={cancelingUser !== null} onClick={() => handleCancelRequest(user.id)}>
                            <UserRoundX size={16} aria-hidden="true" />{t('Hủy lời mời', 'Cancel request')}
                          </button>
                        ) : user.requestStatus === 'received' ? (
                          <button className="btn btn-primary friend-btn" onClick={() => handleAcceptRequest(user.id, user.name || user.fullName)}>
                            <Check size={16} />{t(" Đồng ý", " Accept")}
                          </button>
                        ) : (
                          <button className="btn btn-outline friend-btn" onClick={() => handleAddFriend(user.id, user.name || user.fullName)}>
                            <UserPlus size={16} />{t(" Kết bạn", " Add friend")}
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

        </div>
      </motion.div>
    </div>
  );
};

export default FriendModal;
