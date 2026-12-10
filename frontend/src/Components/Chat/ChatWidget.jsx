import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, X, Send, ChevronLeft, User, Users, MapPin, ExternalLink, CalendarPlus, Maximize2, Minimize2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { chatService } from '../../services/chatService';
import { friendService } from '../../services/friendService';
import { useAuth } from '../../context/AuthContext';
import { useDraft } from '../../hooks/useDraft';
import { useNotifications } from '../../context/NotificationContext';
import BrandMascot from '../Common/BrandMascot';
import PlanDialog from '../Layout/PlanDialog';
import StartLocationPicker from '../Layout/StartLocationPicker';
import { assistantService, ASSISTANT_PROMPTS, createAssistantRequestId } from '../../services/assistantService';
import { itineraryService } from '../../services/itineraryService';
import { locationService } from '../../services/locationService';
import './ChatWidget.css';
import { assistantStorageKey, parseAssistantState, serializeAssistantState } from '../../utils/assistantSession';

// Measured in the shared Chrome tab before opening the planner form.
// Keep this reference fixed; only the viewport scale changes at runtime.
const ASSISTANT_FORM_REFERENCE = Object.freeze({
  width: 296,
  height: 372,
  viewportWidth: 320,
  viewportHeight: 480
});

const ChatWidget = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, authSessionId } = useAuth();
  const { pushNotification } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('groups'); // 'groups' | 'friends'
  const [activeFriend, setActiveFriend] = useState(null); // The friend currently chatting with (1-1)
  const [activeTrip, setActiveTrip] = useState(null); // The trip group currently chatting with
  const [recentChats, setRecentChats] = useState([]);
  const [friends, setFriends] = useState([]);
  const [tripGroups, setTripGroups] = useState([]);
  const [messages, setMessages] = useState([]);
  const conversation = activeTrip ? `trip:${activeTrip.tripId || activeTrip.id}` : `friend:${activeFriend?.id ?? ''}`;
  const [newMessage, setNewMessage] = useDraft(`chat:${conversation}`, 'message', '');
  const [totalUnread, setTotalUnread] = useState(0);
  const [assistantQuestion, setAssistantQuestion] = useState('');
  const [assistantMessages, setAssistantMessages] = useState([]);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantContext, setAssistantContext] = useState({});
  const [assistantTrips, setAssistantTrips] = useState([]);
  const [addPlace, setAddPlace] = useState(null);
  const [addTripId, setAddTripId] = useState('');
  const [addDate, setAddDate] = useState('');
  const [addStatus, setAddStatus] = useState('');
  const [chatPlan, setChatPlan] = useState(null);
  const [chatPlanStatus, setChatPlanStatus] = useState('');
  const [assistantSize, setAssistantSize] = useState({ width: 360, height: 520 });
  const [assistantExpanded, setAssistantExpanded] = useState(false);

  const messagesEndRef = useRef(null);
  const assistantInputRef = useRef(null);
  const assistantMessageRefs = useRef(new Map());
  const assistantScrollTargetRef = useRef(null);
  const assistantScrollRequestedRef = useRef(false);
  const assistantDialogRef = useRef(null);
  const assistantResizeRef = useRef(null);
  const chatPlanPreviousSizeRef = useRef(null);
  const addPlaceTriggerRef = useRef(null);
  const planningNavigationRef = useRef(false);
  const chatSnapshotRef = useRef(new Map());
  const initializedRef = useRef(false);
  const activeFriendRef = useRef(null);
  const activeTripRef = useRef(null);
  const isOpenRef = useRef(false);
  const pushNotificationRef = useRef(pushNotification);
  const assistantSessionRef = useRef('');
  const assistantRequestGenerationRef = useRef(0);
  const assistantHydratedKeyRef = useRef(null);
  const assistantRestorePendingRef = useRef(false);
  const hasAssistantConversation = assistantMessages.length > 0;

  const getAssistantSizeLimits = useCallback(() => {
    const compact = window.innerWidth <= 520;
    const horizontalGap = compact ? 24 : 48;
    const verticalGap = compact ? 96 : 124;
    const maxWidth = Math.max(280, window.innerWidth - horizontalGap);
    const maxHeight = Math.max(320, window.innerHeight - verticalGap);
    const viewportScale = Math.min(
      window.innerWidth / ASSISTANT_FORM_REFERENCE.viewportWidth,
      window.innerHeight / ASSISTANT_FORM_REFERENCE.viewportHeight
    );
    const desiredMinWidth = chatPlan
      ? Math.round(ASSISTANT_FORM_REFERENCE.width * viewportScale)
      : 320;
    const desiredMinHeight = chatPlan
      ? Math.round(ASSISTANT_FORM_REFERENCE.height * viewportScale)
      : (hasAssistantConversation ? 500 : 420);
    const minWidth = compact ? Math.min(320, Math.max(280, window.innerWidth - horizontalGap)) : 320;
    const formMinWidth = Math.min(desiredMinWidth, maxWidth);
    const minHeight = Math.min(compact ? Math.min(420, Math.max(360, maxHeight)) : desiredMinHeight, maxHeight);
    return {
      minWidth: chatPlan ? formMinWidth : minWidth,
      maxWidth: Math.max(formMinWidth, maxWidth),
      minHeight,
      maxHeight: Math.max(minHeight, maxHeight)
    };
  }, [chatPlan, hasAssistantConversation]);

  const clampAssistantSize = useCallback(size => {
    const limits = getAssistantSizeLimits();
    return {
      width: Math.round(Math.min(limits.maxWidth, Math.max(limits.minWidth, size.width))),
      height: Math.round(Math.min(limits.maxHeight, Math.max(limits.minHeight, size.height)))
    };
  }, [getAssistantSizeLimits]);

  const setAssistantPreset = preset => {
    const limits = getAssistantSizeLimits();
    if (preset === 'expanded') {
      setAssistantExpanded(true);
      setAssistantSize({ width: limits.maxWidth, height: limits.maxHeight });
    } else {
      setAssistantExpanded(false);
      setAssistantSize(clampAssistantSize({ width: 360, height: 520 }));
    }
  };

  useEffect(() => {
    if (chatPlan && !chatPlanPreviousSizeRef.current) {
      chatPlanPreviousSizeRef.current = { size: assistantSize, expanded: assistantExpanded };
      const limits = getAssistantSizeLimits();
      setAssistantExpanded(false);
      setAssistantSize(current => clampAssistantSize({
        width: Math.max(current.width, limits.minWidth),
        height: Math.max(current.height, limits.minHeight)
      }));
      return;
    }
    if (!chatPlan && chatPlanPreviousSizeRef.current) {
      const previous = chatPlanPreviousSizeRef.current;
      chatPlanPreviousSizeRef.current = null;
      setAssistantExpanded(previous.expanded);
      setAssistantSize(clampAssistantSize(previous.size));
    }
  }, [assistantExpanded, assistantSize, chatPlan, clampAssistantSize, getAssistantSizeLimits]);

  const handleAssistantResizeStart = event => {
    if (window.innerWidth <= 520 && window.innerWidth - 24 < 320) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    assistantResizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      size: assistantSize
    };
    setAssistantExpanded(false);
  };

  const handleAssistantResizeMove = event => {
    const resize = assistantResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    event.preventDefault();
    setAssistantSize(clampAssistantSize({
      width: resize.size.width - (event.clientX - resize.startX),
      height: resize.size.height - (event.clientY - resize.startY)
    }));
  };

  const handleAssistantResizeEnd = event => {
    if (assistantResizeRef.current?.pointerId === event.pointerId) assistantResizeRef.current = null;
  };

  const handleAssistantResizeKeyDown = event => {
    const step = event.shiftKey ? 80 : 24;
    const next = { ...assistantSize };
    if (event.key === 'ArrowLeft') next.width += step;
    else if (event.key === 'ArrowRight') next.width -= step;
    else if (event.key === 'ArrowUp') next.height += step;
    else if (event.key === 'ArrowDown') next.height -= step;
    else if (event.key === 'Home') { setAssistantPreset('expanded'); event.preventDefault(); return; }
    else if (event.key === 'End') { setAssistantPreset('compact'); event.preventDefault(); return; }
    else return;
    event.preventDefault();
    setAssistantExpanded(false);
    setAssistantSize(clampAssistantSize(next));
  };

  useEffect(() => {
    const handleViewportChange = () => setAssistantSize(current => clampAssistantSize(current));
    window.addEventListener('resize', handleViewportChange);
    window.visualViewport?.addEventListener('resize', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.visualViewport?.removeEventListener('resize', handleViewportChange);
    };
  }, [clampAssistantSize]);

  const assistantKey = assistantStorageKey(user, authSessionId);

  useEffect(() => {
    const generation = ++assistantRequestGenerationRef.current;
    assistantSessionRef.current = assistantKey || '';
    assistantHydratedKeyRef.current = null;
    assistantRestorePendingRef.current = Boolean(assistantKey);
    if (!assistantKey) {
      setAssistantMessages([]);
      setAssistantContext({});
      setChatPlan(null);
      setAssistantLoading(false);
      return;
    }
    const restored = parseAssistantState(sessionStorage.getItem(assistantKey));
    setAssistantMessages(restored.messages);
    setAssistantContext(restored.context);
    setChatPlan(restored.chatPlan);
    setAssistantLoading(false);
    setChatPlanStatus('');
    assistantHydratedKeyRef.current = assistantKey;
    return () => { if (assistantRequestGenerationRef.current === generation) assistantRequestGenerationRef.current += 1; };
  }, [assistantKey]);

  useEffect(() => {
    if (!assistantKey || assistantHydratedKeyRef.current !== assistantKey) return;
    if (assistantRestorePendingRef.current) {
      assistantRestorePendingRef.current = false;
      return;
    }
    sessionStorage.setItem(assistantKey, serializeAssistantState(assistantMessages, assistantContext, chatPlan));
  }, [assistantKey, assistantMessages, assistantContext, chatPlan]);

  useEffect(() => {
    pushNotificationRef.current = pushNotification;
  }, [pushNotification]);

  useEffect(() => {
    activeFriendRef.current = activeFriend;
  }, [activeFriend]);

  useEffect(() => {
    activeTripRef.current = activeTrip;
  }, [activeTrip]);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (location.pathname !== '/planner') {
      planningNavigationRef.current = false;
      if (chatPlanStatus === 'Đang mở trang lập kế hoạch…') setChatPlanStatus('');
    }
  }, [location.pathname, chatPlanStatus]);

  // Listen to open-trip-chat custom window event
  useEffect(() => {
    const handleOpenTripChat = async (e) => {
      const { itineraryId, tripName } = e.detail || {};
      if (!itineraryId) return;
      setIsOpen(true);
      setActiveTab('groups');
      setActiveFriend(null);

      try {
        const groups = await chatService.getTripGroups();
        setTripGroups(groups || []);
        const found = (groups || []).find(g => String(g.id) === String(itineraryId) || String(g.tripId) === String(itineraryId));
        if (found) {
          setActiveTrip(found);
        } else {
          setActiveTrip({
            id: String(itineraryId),
            tripId: String(itineraryId),
            name: tripName || 'Nhóm chuyến đi',
            memberCount: 2
          });
        }
      } catch (_err) {
        setActiveTrip({
          id: String(itineraryId),
          tripId: String(itineraryId),
          name: tripName || 'Nhóm chuyến đi',
          memberCount: 2
        });
      }
    };

    window.addEventListener('open-trip-chat', handleOpenTripChat);
    return () => window.removeEventListener('open-trip-chat', handleOpenTripChat);
  }, []);

  // Load friends, recent chats, and trip groups periodically
  useEffect(() => {
    if (!user) return;
    chatSnapshotRef.current = new Map();
    initializedRef.current = false;

    const detectNewMessages = (chatsData) => {
      const currentUserId = String(user.id);
      const nextSnapshot = new Map();

      (chatsData || []).forEach((chat) => {
        const friendId = String(chat.friendId);
        const lastMessageAt = chat.lastMessageAt ? new Date(chat.lastMessageAt).getTime() : 0;
        nextSnapshot.set(friendId, lastMessageAt);

        const previousAt = chatSnapshotRef.current.get(friendId) || 0;
        const isIncoming = String(chat.senderId || '') !== currentUserId;
        const isActiveConversation = isOpenRef.current && String(activeFriendRef.current?.id || '') === friendId;

        if (
          initializedRef.current &&
          chat.unreadCount > 0 &&
          isIncoming &&
          lastMessageAt > previousAt &&
          !isActiveConversation
        ) {
          pushNotificationRef.current({
            id: `message_${friendId}_${lastMessageAt}`,
            type: 'message',
            title: `Tin nhắn mới từ ${chat.friendName || 'Bạn bè'}`,
            message: chat.lastMessage || 'Bạn có một tin nhắn mới.',
            createdAt: chat.lastMessageAt || new Date().toISOString()
          });
        }
      });

      chatSnapshotRef.current = nextSnapshot;
      initializedRef.current = true;
    };

    const loadData = async () => {
      try {
        const [friendsData, chatsData, groupsData] = await Promise.all([
          friendService.getFriends().catch(() => []),
          chatService.getRecentChats().catch(() => []),
          chatService.getTripGroups().catch(() => [])
        ]);

        detectNewMessages(chatsData || []);
        setFriends(friendsData || []);
        setRecentChats(chatsData || []);
        setTripGroups(groupsData || []);

        const unread = (chatsData || []).reduce((sum, chat) => sum + (chat.unreadCount || 0), 0);
        setTotalUnread(unread);
      } catch (error) {
        console.error("Failed to load chat data:", error);
      }
    };

    loadData();
    const interval = setInterval(loadData, 5000);

    return () => clearInterval(interval);
  }, [user?.id, user]);

  // Load 1-1 conversation messages when a friend is selected
  useEffect(() => {
    if (!activeFriend) return;

    const loadMessages = async () => {
      try {
        const msgs = await chatService.getMessages(activeFriend.id);
        setMessages(msgs || []);

        if (msgs.some(m => m.receiverId === String(user.id) && !m.isRead)) {
          await chatService.markAsRead(activeFriend.id);
          setRecentChats(prev => prev.map(c =>
            c.friendId === activeFriend.id ? { ...c, unreadCount: 0 } : c
          ));
          setTotalUnread(prev => Math.max(0, prev - msgs.filter(m => m.receiverId === String(user.id) && !m.isRead).length));
          chatService.getRecentChats()
            .then((chatsData) => setRecentChats(chatsData || []))
            .catch((error) => console.error("Failed to refresh recent chats:", error));
        }
      } catch (error) {
        console.error("Failed to load friend messages:", error);
      }
    };

    loadMessages();
    const interval = setInterval(loadMessages, 3000);
    return () => clearInterval(interval);
  }, [activeFriend, user]);

  // Load Trip Group conversation messages when a trip is selected
  useEffect(() => {
    if (!activeTrip) return;

    const loadGroupMessages = async () => {
      try {
        const tripId = activeTrip.tripId || activeTrip.id;
        const msgs = await chatService.getTripGroupMessages(tripId);
        setMessages(msgs || []);
      } catch (error) {
        console.error("Failed to load trip group messages:", error);
      }
    };

    loadGroupMessages();
    const interval = setInterval(loadGroupMessages, 3000);
    return () => clearInterval(interval);
  }, [activeTrip]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!newMessage.trim()) return;

    const content = newMessage.trim();
    setNewMessage('');

    try {
      if (activeFriend) {
        const msg = await chatService.sendMessage(activeFriend.id, content);
        setMessages(prev => [...prev, msg]);
        chatService.getRecentChats()
          .then((chatsData) => setRecentChats(chatsData || []))
          .catch(console.error);
      } else if (activeTrip) {
        const tripId = activeTrip.tripId || activeTrip.id;
        const msg = await chatService.sendTripGroupMessage(tripId, content);
        setMessages(prev => [...prev, msg]);
        chatService.getTripGroups()
          .then((groups) => setTripGroups(groups || []))
          .catch(console.error);
      }
    } catch (error) {
      setNewMessage(current => current || newMessage);
      console.error("Failed to send message:", error);
    }
  };

  const askAssistant = async (question = assistantQuestion, requestIdOverride = null, contextOverride = null, existingAssistantMessageId = null) => {
    const value = question.trim();
    if (!value || assistantLoading) return;
    if (chatPlan && /^(từ|xuất phát|khởi hành)\b/i.test(value)) {
      const requestId = createAssistantRequestId();
      const userMessageId = `assistant-user-${requestId}`;
      const replyId = `assistant-plan-note-${requestId}`;
      const departure = value.replace(/^(từ|xuất phát|khởi hành)\s*/i, '').trim();
      updateChatPlan({ departure });
      setAssistantQuestion('');
      setAssistantMessages(previous => [...previous, { id: userMessageId, role: 'user', text: value }, { id: replyId, role: 'assistant', text: `Đã ghi nhận nơi xuất phát: ${departure}. Bạn có thể bấm “Tạo lịch trình” để tiếp tục.` }]);
      requestAnimationFrame(() => assistantInputRef.current?.focus());
      return;
    }
    const requestId = requestIdOverride || createAssistantRequestId();
    const userMessageId = `assistant-user-${requestId}`;
    const assistantMessageId = existingAssistantMessageId || `assistant-reply-${requestId}`;
    const requestGeneration = assistantRequestGenerationRef.current;
    const requestSessionKey = assistantSessionRef.current;
    setAssistantQuestion('');
    assistantScrollRequestedRef.current = true;
    assistantScrollTargetRef.current = assistantMessageId;
    setAssistantMessages(previous => existingAssistantMessageId
      ? previous.map(message => message.id === assistantMessageId ? { ...message, text: 'Đang tìm thông tin du lịch…', pending: true, error: false } : message)
      : [...previous, { id: userMessageId, role: 'user', text: value }, { id: assistantMessageId, role: 'assistant', text: 'Đang tìm thông tin du lịch…', pending: true, question: value, requestId }]);
    setAssistantLoading(true);
    try {
      let context = contextOverride || assistantContext;
      // Ask for device location only for a weather request, and only pass it after success.
      if (/thời tiết|mưa|nắng|nhiệt độ|dự báo/i.test(value) && navigator.geolocation && !context.deviceLocation) {
        try {
          const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 }));
          context = { ...context, locationPermissionGranted: true, deviceLocation: { latitude: position.coords.latitude, longitude: position.coords.longitude } };
        } catch (_locationError) {
          // The backend will ask for a city when permission is denied/unavailable.
        }
      }
      setAssistantMessages(previous => previous.map(message => message.id === assistantMessageId ? { ...message, question: value, requestId, requestContext: context } : message));
      const result = await assistantService.ask(value, context, requestId);
      if (requestGeneration !== assistantRequestGenerationRef.current || requestSessionKey !== assistantSessionRef.current) return;
      setAssistantContext(result.context || assistantContext);
      assistantScrollRequestedRef.current = true;
      setAssistantMessages(previous => previous.map(message => message.id === assistantMessageId
        ? { ...message, text: result.answer, pending: false, error: false, retryable: Boolean(result.retryable), analysisError: Boolean(result.analysisError), sources: result.sources || [], places: result.places || [], plans: result.plans || [], planningDefaults: result.planningDefaults || null }
        : message));
    } catch (error) {
      if (requestGeneration !== assistantRequestGenerationRef.current || requestSessionKey !== assistantSessionRef.current) return;
      assistantScrollRequestedRef.current = true;
      setAssistantMessages(previous => previous.map(message => message.id === assistantMessageId
        ? { ...message, text: error.response?.data?.message || 'Trợ lý hiện chưa phản hồi. Vui lòng thử lại sau.', pending: false, error: true, retryable: true }
        : message));
    } finally {
      if (requestGeneration === assistantRequestGenerationRef.current && requestSessionKey === assistantSessionRef.current) {
        setAssistantLoading(false);
        requestAnimationFrame(() => assistantInputRef.current?.focus());
      }
    }
  };

  const retryAssistant = message => askAssistant(message.question, message.requestId, message.requestContext || assistantContext, message.id);

  useEffect(() => {
    if (!assistantScrollRequestedRef.current) return;
    const target = assistantMessageRefs.current.get(assistantScrollTargetRef.current);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    assistantScrollRequestedRef.current = false;
  }, [assistantMessages]);

  const openAddPlace = async (place) => {
    addPlaceTriggerRef.current = document.activeElement;
    setAddPlace(place);
    setAddStatus('');
    try {
      const trips = await itineraryService.getAll();
      setAssistantTrips(trips || []);
      setAddTripId(String(trips?.[0]?.id || ''));
      setAddDate('');
    } catch (_error) {
      setAssistantTrips([]);
      setAddStatus('Không tải được danh sách chuyến đi. Bạn có thể thử lại.');
    }
  };

  const closeAddPlace = () => {
    setAddPlace(null);
    requestAnimationFrame(() => addPlaceTriggerRef.current?.focus?.());
  };

  const openAiPlanner = (defaults = {}, suggestedPlaces = [], suggestedPlans = []) => {
    const firstPlan = suggestedPlans.find(plan => plan?.destination);
    const destinations = [...new Set(suggestedPlans.map(plan => plan?.destination).filter(Boolean))];
    const destination = defaults.destination || firstPlan?.destination || '';
    const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const destinationKey = normalize(destination);
    const places = [...new Map(suggestedPlaces.filter(place => place?.id).map(place => [String(place.id), place])).values()]
      .filter(place => {
        if (!destinationKey) return true;
        const area = normalize([place.region, place.city, place.province, place.address].filter(Boolean).join(' '));
        return !area || area.includes(destinationKey);
      });
    setChatPlan({
      destination,
      departure: defaults.departure || defaults.startLocation?.address || defaults.startLocation?.name || '',
      startDate: defaults.startDate || '',
      totalDays: Number(defaults.totalDays) || 1,
      travelerCount: Number(defaults.travelerCount) || 1,
      budget: defaults.budget == null ? '' : String(defaults.budget),
      places,
      destinations,
      startLocation: defaults.startLocation || null
    });
    setChatPlanStatus('');
  };

  const updateChatPlan = changes => setChatPlan(previous => ({ ...previous, ...changes }));
  const getCurrentLocation = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Thiết bị không hỗ trợ lấy vị trí.'));
    navigator.geolocation.getCurrentPosition(position => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude, name: 'Vị trí hiện tại' }), () => reject(new Error('Không lấy được vị trí. Hãy cho biết thành phố hoặc khu vực xuất phát.')), { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 });
  });
  const submitChatPlan = async event => {
    event.preventDefault();
    if (!chatPlan || assistantLoading || planningNavigationRef.current || chatPlanStatus === 'Đang mở trang lập kế hoạch…') return;
    const totalDays = Number(chatPlan.totalDays);
    const travelerCount = Number(chatPlan.travelerCount);
    const budget = chatPlan.budget === '' ? null : Number(chatPlan.budget);
    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    if (!chatPlan.destination?.trim() || !chatPlan.startDate || chatPlan.startDate < todayIso || !Number.isInteger(totalDays) || totalDays < 1 || totalDays > 30 || !Number.isInteger(travelerCount) || travelerCount < 1 || !Number.isFinite(budget ?? 0) || (budget != null && budget < 0)) {
      setChatPlanStatus('Hãy điền điểm đến, ngày đi, thời lượng và số người.');
      return;
    }
    setChatPlanStatus('Đang mở trang lập kế hoạch…');
    try {
      let startLocation = chatPlan.startLocation;
      if (!startLocation && /vị trí hiện tại|địa điểm hiện tại/i.test(chatPlan.departure || '')) startLocation = await getCurrentLocation();
      if (!startLocation) {
        const found = await locationService.searchLocations(chatPlan.departure, 1);
        const candidate = (found?.locations || found || [])[0];
        if (candidate) startLocation = { latitude: candidate.latitude ?? candidate.lat, longitude: candidate.longitude ?? candidate.lng, name: candidate.name, address: candidate.address };
      }
      if (!startLocation || !Number.isFinite(Number(startLocation.latitude)) || !Number.isFinite(Number(startLocation.longitude))) throw new Error('Bạn xuất phát từ đâu? Hãy nhập thành phố/khu vực hoặc chọn vị trí hiện tại khi đã cấp quyền.');
      const end = new Date(`${chatPlan.startDate}T00:00:00`);
      end.setDate(end.getDate() + totalDays - 1);
      const endDate = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
      const params = new URLSearchParams({ destination: chatPlan.destination.trim(), totalDays: String(totalDays), travelerCount: String(travelerCount), startDate: chatPlan.startDate, endDate, autoRun: '1', autoRunToken: `${Date.now()}-${Math.random().toString(36).slice(2)}`, startLat: String(startLocation.latitude), startLng: String(startLocation.longitude), startName: startLocation.name || startLocation.address || chatPlan.departure || 'Nơi xuất phát' });
      if (budget != null) params.set('budget', String(budget));
      if (chatPlan.departure) params.set('departure', chatPlan.departure);
      const selectedIds = [...new Set(chatPlan.places.map(place => String(place.id)).filter(id => /^\d+$/.test(id)))];
      if (selectedIds.length) params.set('selectedLocationIds', selectedIds.join(','));
      planningNavigationRef.current = true;
      navigate(`/planner?${params.toString()}`);
    } catch (error) {
      planningNavigationRef.current = false;
      setChatPlanStatus(error.response?.data?.message || error.message || 'Chưa mở được trang lập kế hoạch. Bạn có thể thử lại.');
    }
  };

  const confirmAddPlace = async (event) => {
    event.preventDefault();
    if (!addPlace?.id || !addTripId) return;
    setAddStatus('Đang lưu…');
    try {
      await itineraryService.addItem(addTripId, { locationId: addPlace.id, day: addDate ? Number(addDate) : undefined, assistantSuggestion: true });
      setAddStatus('Đã thêm vào lịch trình.');
    } catch (error) {
      setAddStatus(error.response?.data?.message || 'Lưu thất bại. Bạn có thể thử lại.');
    }
  };

  const handleOpenFriendChat = (friend) => {
    setActiveTrip(null);
    setActiveFriend(friend);
  };

  const handleOpenTripChat = (trip) => {
    setActiveFriend(null);
    setActiveTrip(trip);
  };

  const handleBackToList = () => {
    setActiveFriend(null);
    setActiveTrip(null);
  };

  const handleClose = () => {
    setIsOpen(false);
    setActiveFriend(null);
    setActiveTrip(null);
  };

  const closeAssistant = () => {
    assistantDialogRef.current?.close();
    setAssistantOpen(false);
  };

  const openAssistant = () => {
    assistantDialogRef.current?.show();
    setAssistantOpen(true);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Merge recent chats and friends
  const displayFriendList = friends.map(f => {
    const recent = recentChats.find(c => c.friendId === String(f.id));
    return {
      id: String(f.id),
      name: f.name,
      avatar: f.avatar,
      lastMessage: recent?.lastMessage || '',
      unreadCount: recent?.unreadCount || 0,
      lastMessageAt: recent?.lastMessageAt || 0
    };
  }).sort((a, b) => {
    if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
    return new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0);
  });

  const isChatting = Boolean(activeFriend || activeTrip);
  const selectedAssistantTrip = assistantTrips.find(trip => String(trip.id) === String(addTripId));
  const derivedTripDays = selectedAssistantTrip?.startDate && selectedAssistantTrip?.endDate
    ? Math.max(1, Math.round((new Date(selectedAssistantTrip.endDate) - new Date(selectedAssistantTrip.startDate)) / 86400000) + 1)
    : 1;
  const addDayCount = Math.min(365, Math.max(1, Number(selectedAssistantTrip?.totalDays) || derivedTripDays));

  return (
    <div className={`chat-widget-container${isOpen && (assistantOpen || assistantDialogRef.current?.open) ? ' has-both-open' : ''}`}>
      <dialog ref={assistantDialogRef} onClose={() => setAssistantOpen(false)} className={`chat-assistant-dialog${isOpen && (assistantOpen || assistantDialogRef.current?.open) ? ' assistant-open-with-chat' : ''}${assistantExpanded ? ' is-expanded' : ''}${hasAssistantConversation ? ' has-conversation' : ''}${chatPlan ? ' has-plan-form' : ''}${assistantSize.height < 500 ? ' is-density-compact' : ''}`} aria-labelledby="assistant-dialog-title" style={{ width: `${assistantSize.width}px`, height: `${assistantSize.height}px` }}>
        <div className="chat-assistant-header">
          <h2 id="assistant-dialog-title">Trợ lý PlanTravel</h2>
          <div className="chat-assistant-header-actions">
            <button type="button" onClick={() => setAssistantPreset(assistantExpanded ? 'compact' : 'expanded')} aria-label={assistantExpanded ? 'Thu gọn khung trợ lý' : 'Mở rộng khung trợ lý'}>
              {assistantExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
            <button type="button" onClick={closeAssistant} aria-label="Đóng trợ lý"><X size={20} /></button>
          </div>
        </div>
        <div className="chat-assistant-body">
          <BrandMascot />
          <p>Xin chào! Mình là trợ lý du lịch PlanTravel.</p>
          {assistantMessages.length === 0 && <div className="assistant-prompts">
            {ASSISTANT_PROMPTS.map(prompt => <button key={prompt} type="button" onClick={() => askAssistant(prompt)}>{prompt}</button>)}
          </div>}
          <div className="assistant-messages" aria-live="polite">
            {assistantMessages.map((message, index) => (
              <div key={message.id || `${message.role}-${index}`} ref={message.id ? node => { if (node) assistantMessageRefs.current.set(message.id, node); else assistantMessageRefs.current.delete(message.id); } : undefined} className={`assistant-message-wrap ${message.role}`}>
                <p className={`assistant-message ${message.role}`}>{message.text}</p>
                {message.retryable && !message.pending && message.question && <button type="button" className="assistant-retry" onClick={() => retryAssistant(message)} disabled={assistantLoading}>Thử lại</button>}
                {message.sources?.length > 0 && <div className="assistant-sources">
                  {message.sources.map(source => <a key={`${source.type}-${source.id || source.title}`} href={source.url || '#'} target={source.url?.startsWith('http') ? '_blank' : undefined} rel="noreferrer"><ExternalLink size={13} /> {source.title} <small>· {source.kind}</small></a>)}
                </div>}
                {message.places?.filter(place => place.id).map(place => <div key={place.id} className="assistant-place-actions"><button type="button" className="assistant-add-place" onClick={() => openAddPlace(place)}><CalendarPlus size={14} /> Thêm “{place.name}” vào chuyến đi</button></div>)}
                {message.plans?.filter(plan => plan.destination).map(plan => <div key={plan.id} className="assistant-plan-card"><strong>{plan.title}</strong><span>{plan.destination}</span></div>)}
                {(message.places?.some(place => place.id) || message.plans?.some(plan => plan.destination)) && <button type="button" className="assistant-plan-all" onClick={() => openAiPlanner({ ...(message.planningDefaults || {}), destination: message.planningDefaults?.destination || message.plans?.[0]?.destination || assistantContext.place }, message.places || [], message.plans || [])}>Lập kế hoạch bằng AI</button>}
              </div>
            ))}
          </div>
          {chatPlan && <form className="assistant-plan-form" onSubmit={submitChatPlan}>
            <div className="assistant-plan-form-heading"><strong>Lập kế hoạch trong chat</strong><button type="button" onClick={() => setChatPlan(null)} aria-label="Đóng lập kế hoạch"><X size={16} /></button></div>
            {chatPlan.destinations.length > 1 ? <label>Chọn điểm đến<select required value={chatPlan.destination} onChange={event => updateChatPlan({ destination: event.target.value })}>{chatPlan.destinations.map(destination => <option key={destination} value={destination}>{destination}</option>)}</select></label> : <label>Điểm đến<input required value={chatPlan.destination} onChange={event => updateChatPlan({ destination: event.target.value })} /></label>}
            <div className="assistant-plan-departure">
              <label>Nơi xuất phát<input required value={chatPlan.departure} onChange={event => updateChatPlan({ departure: event.target.value, startLocation: null })} placeholder="Thành phố hoặc ‘Vị trí hiện tại’" /></label>
              <StartLocationPicker value={chatPlan.startLocation} onConfirm={point => updateChatPlan({ departure: point.address || point.name || 'Vị trí đã ghim', startLocation: point })} />
            </div>
            <div className="assistant-plan-form-row"><label>Ngày đi<input required type="date" value={chatPlan.startDate} onChange={event => updateChatPlan({ startDate: event.target.value })} /></label><label>Số ngày<input required type="number" min="1" max="30" value={chatPlan.totalDays} onChange={event => updateChatPlan({ totalDays: event.target.value })} /></label></div>
            <div className="assistant-plan-form-row"><label>Số người<input required type="number" min="1" max="100" value={chatPlan.travelerCount} onChange={event => updateChatPlan({ travelerCount: event.target.value })} /></label><label>Ngân sách dự kiến<input type="number" min="0" value={chatPlan.budget} onChange={event => updateChatPlan({ budget: event.target.value })} placeholder="VNĐ" /></label></div>
            {chatPlan.places.length > 0 && <p className="assistant-plan-selected">Đang giữ {chatPlan.places.length} điểm đã gợi ý: {chatPlan.places.map(place => place.name).join(', ')}</p>}
            {chatPlanStatus && <p role="status" className="assistant-plan-status">{chatPlanStatus}</p>}
            <button type="submit" className="btn btn-primary" disabled={chatPlanStatus === 'Đang mở trang lập kế hoạch…'}>Tạo lịch trình</button>
          </form>}
          <form className="assistant-input" onSubmit={event => { event.preventDefault(); askAssistant(); }}>
            <input ref={assistantInputRef} value={assistantQuestion} onChange={event => setAssistantQuestion(event.target.value)} maxLength={1000} placeholder="Hỏi về địa điểm, lịch trình hoặc thời tiết…" />
            <button type="submit" disabled={!assistantQuestion.trim() || assistantLoading} aria-label="Gửi câu hỏi trợ lý"><Send size={16} /></button>
          </form>
        </div>
        <button type="button" className="chat-assistant-resize-handle" aria-label="Thay đổi kích thước khung trợ lý" title="Kéo để thay đổi kích thước; dùng phím mũi tên khi đang chọn" onPointerDown={handleAssistantResizeStart} onPointerMove={handleAssistantResizeMove} onPointerUp={handleAssistantResizeEnd} onPointerCancel={handleAssistantResizeEnd} onLostPointerCapture={handleAssistantResizeEnd} onKeyDown={handleAssistantResizeKeyDown}>
          <span aria-hidden="true" />
        </button>
      </dialog>
      {addPlace && <PlanDialog title="Thêm địa điểm vào chuyến đi" onClose={closeAddPlace} className="assistant-add-dialog">
        <form onSubmit={confirmAddPlace}>
          <p className="assistant-add-intro">Địa điểm đang thêm: <strong>{addPlace.name}</strong></p>
          <label>Chọn chuyến đi
            <select value={addTripId} onChange={event => setAddTripId(event.target.value)} required>
              <option value="">Chọn chuyến đi</option>
              {assistantTrips.map(trip => <option key={trip.id} value={trip.id}>{trip.name || trip.title || `Chuyến đi #${trip.id}`}</option>)}
            </select>
          </label>
          <label>Ngày trong chuyến đi
            <select value={addDate} onChange={event => setAddDate(event.target.value)} required>
              <option value="">Chọn ngày</option>
              {Array.from({ length: addDayCount }, (_, index) => <option key={index + 1} value={index + 1}>Ngày {index + 1}</option>)}
            </select>
          </label>
          {addStatus && <p role="status">{addStatus}</p>}
          <div className="assistant-add-actions"><button type="button" className="btn btn-secondary" onClick={closeAddPlace}>Huỷ</button><button type="submit" className="btn btn-primary" disabled={!addTripId || !addDate || addStatus === 'Đang lưu…'}>Xác nhận thêm</button></div>
          {addStatus === 'Đã thêm vào lịch trình.' && <a className="assistant-open-trip" href={`/trip/${addTripId}`}>Mở lịch trình đã cập nhật</a>}
        </form>
      </PlanDialog>}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="chat-panel"
          >
            {/* Header */}
            <div className="chat-header">
              {isChatting ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    onClick={handleBackToList}
                    style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer', padding: 0, display: 'flex' }}
                    aria-label="Quay lại"
                  >
                    <ChevronLeft size={22} />
                  </button>
                  <div className="chat-header-title-box">
                    <h3>{activeTrip ? activeTrip.name : activeFriend.name}</h3>
                    <span className="chat-header-subtitle">
                      {activeTrip ? `${activeTrip.memberCount || 2} thành viên trong nhóm` : 'Đang trò chuyện trực tiếp'}
                    </span>
                  </div>
                </div>
              ) : (
                <h3><MessageCircle size={20} /> Tin nhắn & Nhóm lập kế hoạch</h3>
              )}
              <div className="chat-header-actions">
                <button type="button" onClick={handleClose} aria-label="Đóng tin nhắn"><X size={18} /></button>
              </div>
            </div>

            {/* Tabs (when not inside a conversation) */}
            {!isChatting && (
              <div className="chat-tabs">
                <button
                  type="button"
                  className={`chat-tab-btn ${activeTab === 'groups' ? 'active' : ''}`}
                  onClick={() => setActiveTab('groups')}
                >
                  <Users size={16} /> Nhóm chuyến đi
                  <span className="chat-tab-badge">{tripGroups.length}</span>
                </button>
                <button
                  type="button"
                  className={`chat-tab-btn ${activeTab === 'friends' ? 'active' : ''}`}
                  onClick={() => setActiveTab('friends')}
                >
                  <User size={16} /> Bạn bè
                  {totalUnread > 0 && <span className="chat-tab-badge">{totalUnread}</span>}
                </button>
              </div>
            )}

            {/* Body */}
            {!isChatting ? (
              activeTab === 'groups' ? (
                /* Trip Groups List */
                <div className="chat-trip-list">
                  {tripGroups.length > 0 ? (
                    tripGroups.map(trip => (
                      <button
                        key={trip.id}
                        type="button"
                        className="chat-trip-item"
                        onClick={() => handleOpenTripChat(trip)}
                      >
                        <div className="chat-trip-avatar-icon">
                          <Users size={20} />
                        </div>
                        <div className="chat-trip-info">
                          <p className="chat-trip-name">{trip.name}</p>
                          <div className="chat-trip-meta">
                            <span className="chat-trip-members-badge">
                              {trip.memberCount || 2} thành viên
                            </span>
                            {trip.destination && (
                              <span style={{ fontSize: 11, color: '#94a3b8' }}>• {trip.destination}</span>
                            )}
                          </div>
                          {trip.lastMessage && (
                            <p className="chat-trip-last-message">
                              {trip.lastMessageSender ? `${trip.lastMessageSender}: ` : ''}{trip.lastMessage}
                            </p>
                          )}
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="chat-empty-state">
                      <Users size={44} opacity={0.4} />
                      <p>Chưa có nhóm chuyến đi nào.<br />Khi bạn tạo kế hoạch và thêm bạn bè, nhóm chat sẽ tự động xuất hiện tại đây!</p>
                    </div>
                  )}
                </div>
              ) : (
                /* Friends List */
                <div className="chat-friend-list">
                  {displayFriendList.length > 0 ? (
                    displayFriendList.map(friend => (
                      <button
                        key={friend.id}
                        type="button"
                        className="chat-friend-item"
                        onClick={() => handleOpenFriendChat(friend)}
                      >
                        <img src={friend.avatar || '/avatars/traveler.svg'} alt={friend.name} className="chat-friend-avatar" />
                        <div className="chat-friend-info">
                          <p className="chat-friend-name">{friend.name}</p>
                          {friend.lastMessage && (
                            <p className="chat-friend-last-message">{friend.lastMessage}</p>
                          )}
                        </div>
                        {friend.unreadCount > 0 && (
                          <div className="chat-friend-unread">{friend.unreadCount}</div>
                        )}
                      </button>
                    ))
                  ) : (
                    <div className="chat-empty-state">
                      <User size={44} opacity={0.4} />
                      <p>Bạn chưa có bạn bè nào.<br />Hãy kết bạn để cùng trò chuyện và lên kế hoạch!</p>
                    </div>
                  )}
                </div>
              )
            ) : (
              /* Conversation Messages */
              <div className="chat-conversation">
                <div className="chat-messages">
                  {messages.length > 0 ? (
                    messages.map((msg, idx) => {
                      const isSent = msg.senderId === String(user.id);
                      const isSystem = msg.content?.startsWith('[Hệ thống]');

                      if (isSystem) {
                        return (
                          <div key={msg.id || idx} className="chat-system-message">
                            {msg.content.replace('[Hệ thống]', '').trim()}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={msg.id || idx}
                          className={`chat-message-row ${isSent ? 'sent' : 'received'}`}
                        >
                          {!isSent && (
                            <img
                              src={msg.senderAvatar || '/avatars/traveler.svg'}
                              alt={msg.senderName || 'Thành viên'}
                              className="chat-message-avatar"
                            />
                          )}
                          <div className="chat-message-content-box">
                            {!isSent && activeTrip && msg.senderName && (
                              <span className="chat-message-sender-name">{msg.senderName}</span>
                            )}
                            <div className={`chat-message-bubble ${isSent ? 'chat-message-sent' : 'chat-message-received'}`}>
                              {msg.content}
                              <div className="chat-message-time">
                                {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="chat-empty-state" style={{ padding: '24px' }}>
                      <p>
                        {activeTrip
                          ? 'Chưa có tin nhắn trong nhóm. Hãy cùng bạn bè thảo luận kế hoạch chuyến đi nào!'
                          : `Hãy gửi lời chào đến ${activeFriend?.name}!`}
                      </p>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <form className="chat-input-area" onSubmit={handleSendMessage}>
                  <input
                    type="text"
                    placeholder={activeTrip ? "Nhắn cho cả nhóm chuyến đi..." : "Nhập tin nhắn..."}
                    value={newMessage}
                    onChange={e => setNewMessage(e.target.value)}
                  />
                  <button type="submit" disabled={!newMessage.trim()} aria-label="Gửi tin nhắn">
                    <Send size={16} />
                  </button>
                </form>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {!assistantOpen && !assistantDialogRef.current?.open && (
        <button type="button" className="chat-assistant-mascot" aria-label="Mở trợ lý PlanTravel" aria-haspopup="dialog" onClick={openAssistant}>
          <BrandMascot />
        </button>
      )}
      {!isOpen && (
        <button
          type="button"
          className="chat-widget-button"
          onClick={() => setIsOpen(true)}
          aria-label="Mở tin nhắn"
        >
          <MessageCircle size={26} />
          {totalUnread > 0 && (
            <div className="chat-widget-badge">
              {totalUnread > 9 ? '9+' : totalUnread}
            </div>
          )}
        </button>
      )}
    </div>
  );
};

export default ChatWidget;
