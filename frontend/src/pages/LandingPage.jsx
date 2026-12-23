import { usePreferences } from '../context/PreferencesContext';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useInView, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';
import { ArrowDown, ArrowUpRight, Check, Compass, MapPin, Menu, Pause, Play } from 'lucide-react';
import BrandLogo from '../Components/Common/BrandLogo';
import PreferenceControls from '../Components/Common/PreferenceControls';
import { useAuth } from '../context/AuthContext';
import { homeForRole } from '../utils/authRedirect';
import { handleImageError } from '../utils/destinationImages';
import './LandingPage.css';

const destinationsFor = t => [
  { name: 'Hạ Long', image: 'ha-long', detail: t('Giữa ngàn đảo xanh', 'Among the green islands'), days: 3, stops: [
    ['08:00', t('Đón gió trên vịnh', 'Catch the breeze on the bay'), t('Bắt đầu ngày mới ở cảng Tuần Châu.', 'Start the morning at Tuần Châu Harbor.')],
    ['11:30', t('Một bữa trưa vị biển', 'Seafood for lunch'), t('Thưởng thức hải sản địa phương.', 'Try local seafood.')],
    ['15:00', t('Chèo kayak ở hang Luồn', 'Kayak through Luồn Cave'), t('Đi chậm lại giữa làn nước xanh.', 'Take your time on the emerald water.')],
  ] },
  { name: 'Hội An', image: 'hoi-an', detail: t('Hẹn nhau nơi phố cũ', 'Meet in the old town'), days: 3, stops: [
    ['08:00', t('Cà phê bên sông Hoài', 'Coffee by the Hoài River'), t('Ngắm phố cổ khi ngày vừa thức giấc.', 'Watch the old town wake up.')],
    ['11:30', t('Cao lầu đúng vị Hội An', 'Hội An–style cao lầu'), t('Dừng chân thưởng thức món ngon phố Hội.', 'Stop for the town’s signature noodles.')],
    ['17:00', t('Dạo phố đèn lồng', 'Walk the lantern-lit streets'), t('Theo những con ngõ nhỏ đến Chùa Cầu.', 'Follow the alleys to the Japanese Covered Bridge.')],
  ] },
  { name: 'Đà Lạt', image: 'da-lat', detail: t('Một chút bình yên', 'A quiet escape'), days: 3, stops: [
    ['07:00', t('Dạo quanh hồ Xuân Hương', 'Walk around Xuân Hương Lake'), t('Hít thở buổi sáng trong lành bên hồ.', 'Enjoy the fresh morning air by the water.')],
    ['10:00', t('Ghé ga Đà Lạt', 'Visit Đà Lạt Station'), t('Lưu lại một khung hình giữa kiến trúc xưa.', 'Photograph the historic station.')],
    ['16:00', t('Cà phê giữa đồi thông', 'Coffee in the pine hills'), t('Dành buổi chiều cho chuyện trò và ngắm cảnh.', 'Spend the afternoon catching up and enjoying the view.')],
  ] },
  { name: 'Phú Quốc', image: 'phu-quoc', detail: t('Theo nắng về phía biển', 'Follow the sun to the sea'), days: 4 },
];

const plannerLink = (destination) => `/planner?destination=${encodeURIComponent(destination.name)}&totalDays=${destination.days}`;

const mapStops = [
  { name: 'Hà Nội', x: 135, y: 117, labelX: -19, labelY: -18, anchor: 'end' },
  { name: 'Hạ Long', x: 172, y: 119, labelX: 23, labelY: 8 },
  { name: 'Huế', x: 189, y: 265, labelX: -19, labelY: -12, anchor: 'end' },
  { name: 'Hội An', x: 212, y: 284, labelX: 24, labelY: 14 },
  { name: 'Đà Lạt', x: 215, y: 412, labelX: 24, labelY: 6 },
  { name: 'TP. HCM', x: 159, y: 448, labelX: 20, labelY: 25 },
  { name: 'Phú Quốc', x: 77, y: 468, labelX: -8, labelY: 43 },
];
const mapRoute = 'M135 117 C146 91 172 96 172 119 C157 167 144 207 189 265 C206 258 223 265 212 284 C232 326 255 373 215 412 C198 423 178 425 159 448 C123 475 97 498 77 468';
const scrollSpring = { stiffness: 180, damping: 32, mass: 0.4, restDelta: 0.001 };

function VietnamMap({ progress, activeStop }) {
  const { t } = usePreferences();
  const mapRef = useRef(null);
  const visible = useInView(mapRef, { amount: 0.25 });
  const reducedMotion = useReducedMotion();

  return (
    <div ref={mapRef} className={`landing-vietnam-map${visible ? ' is-in-view' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 520 600" focusable="false">
        <image href="/images/vietnam-outline.svg" width="520" height="600" />
        <path className="vietnam-map-route" d={mapRoute} />
        <motion.path className="vietnam-map-trail" d={mapRoute} style={{ pathLength: reducedMotion ? 1 : progress }} />
        {mapStops.map((stop, index) => (
          <g className="vietnam-map-stop" data-active={stop.name === activeStop} key={stop.name} transform={`translate(${stop.x} ${stop.y})`} style={{ '--map-delay': `${index * 0.55}s` }}>
            <circle className="vietnam-map-pulse" r="11" />
            <circle className="vietnam-map-dot" r="5" />
            <text x={stop.labelX} y={stop.labelY} textAnchor={stop.anchor || 'start'}>{stop.name}</text>
          </g>
        ))}
        <g className="vietnam-map-islands">
          <path d="M321 254l4-2 2 3-3 2z M337 261l3-3 3 2-2 3z M350 249l3 1-1 3-3-1z M330 279l4-2 1 3-3 2z M354 275l3-1 2 2-3 2z M343 288l3-2 2 2-3 2z" />
          <text x="355" y="241">{t("Quần đảo Hoàng Sa", "Paracel Islands")}</text>
          <path d="M374 423l3-2 2 3-3 1z M395 441l4-1 1 3-3 1z M411 459l4-2 1 3-3 2z M388 479l3-2 2 2-3 2z M428 488l3-1 2 3-4 1z M405 508l4-2 1 3-3 1z M440 521l3-1 2 2-3 2z M375 503l3 1-1 3-3-1z" />
          <text x="351" y="552">{t("Quần đảo Trường Sa", "Spratly Islands")}</text>
        </g>
        <text className="vietnam-map-sea" x="330" y="370">{t("Biển Đông", "South China Sea")}</text>
      </svg>
    </div>
  );
}

function VietnamJourney({ destinations }) {
  const { t } = usePreferences();
  const sceneRef = useRef(null);
  const reducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: sceneRef, offset: ['start start', 'end end'] });
  const smoothProgress = useSpring(scrollYProgress, scrollSpring);
  const routeProgress = useTransform(smoothProgress, [0, 0.92], [0.03, 1]);
  const mapScale = useTransform(smoothProgress, [0, 0.65], [0.88, 1]);
  const [chapter, setChapter] = useState(0);
  const chapterRef = useRef(0);
  const chapters = [destinations[0], destinations[1], destinations[3]];
  const destination = chapters[chapter];

  useMotionValueEvent(scrollYProgress, 'change', progress => {
    const next = progress < 0.34 ? 0 : progress < 0.67 ? 1 : 2;
    if (next !== chapterRef.current) { chapterRef.current = next; setChapter(next); }
  });

  return (
    <div className="landing-journey-scene" ref={sceneRef}>
      <div className="landing-journey-stage">
        <div className="landing-journey-copy">
          <div className="landing-section-heading">
            <h2 id="destinations-title">{t("Việt Nam, còn nhiều", "There’s more of Vietnam")}<br />{t("điều để thấy.", "to discover.")}</h2>
            <p>{t("Một vịnh biển xanh, một con phố cũ, hay buổi sáng giữa đồi thông. Chuyến đi tiếp theo bắt đầu từ nơi bạn muốn đến.", "A green bay, an old street, or a morning among the pines. Your next trip starts somewhere you want to go.")}</p>
          </div>
          <div className="landing-journey-moment">
            <AnimatePresence initial={false}>
              <motion.img key={destination.image} src={`/images/destinations/${destination.image}.jpg`} alt={t(`Khung cảnh ${destination.name}`, `View of ${destination.name}`)}
                width="960" height="540" loading="lazy" onError={handleImageError}
                initial={reducedMotion ? false : { opacity: 0, x: 55, scale: 1.12 }} animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: -55, scale: 1.06 }} transition={{ duration: reducedMotion ? 0 : 0.55, ease: [0.16, 1, 0.3, 1] }} />
            </AnimatePresence>
            <div className="landing-journey-caption"><h3>{destination.name}</h3><p>{destination.detail}</p></div>
          </div>
        </div>
        <motion.div className="landing-journey-map" style={reducedMotion ? undefined : { scale: mapScale }}>
          <VietnamMap progress={routeProgress} activeStop={destination.name} />
        </motion.div>
      </div>
    </div>
  );
}

function ClosingScene({ plannerEntry, plannerLabel }) {
  const { t } = usePreferences();
  const sceneRef = useRef(null);
  const reducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: sceneRef, offset: ['start end', 'end end'] });
  const smoothProgress = useSpring(scrollYProgress, scrollSpring);
  const imageScale = useTransform(smoothProgress, [0, 1], [1.25, 1]);
  const frameScale = useTransform(smoothProgress, [0, 0.8], [0.78, 1]);

  return (
    <section ref={sceneRef} className="landing-closing-scene" aria-labelledby="closing-title">
      <div className="landing-closing">
        <motion.div className="landing-closing-media" style={reducedMotion ? undefined : { scale: frameScale }}>
          <motion.img style={reducedMotion ? undefined : { scale: imageScale }} src="/images/destinations/sa-pa.jpg" alt={t("Thung lũng và núi đồi Sa Pa", "Valleys and mountains in Sa Pa")} width="1600" height="900" loading="lazy" onError={handleImageError} />
        </motion.div>
        <div className="landing-closing-scrim" />
        <div className="landing-closing-copy"><h2 id="closing-title" className="landing-reveal">{t("Chuyến đi tới,", "Your next trip")}<br />{t("là của bạn.", "is yours to make.")}</h2><p>{t("Một nơi mới. Những người thân quen.", "A new place. Familiar faces.")}<br />{t("Và một hành trình theo cách của riêng mình.", "A journey that feels like your own.")}</p><Link {...plannerEntry} className="landing-button">{plannerLabel} <ArrowUpRight size={21} aria-hidden="true" /></Link></div>
      </div>
    </section>
  );
}

export default function LandingPage() {
  const { t } = usePreferences();
  const destinations = destinationsFor(t);
  const { user } = useAuth();
  const accountHome = user ? homeForRole(user.role) : '/login';
  const requiresTravelerAccount = Boolean(user) && accountHome !== '/dashboard';
  const accountLabel = {
    '/login': t('Đăng nhập', "Sign in"),
    '/dashboard': t('Chuyến đi của tôi', "My trips"),
    '/business': t('Quản lý cơ sở', "Manage my business"),
    '/admin': t('Trang quản trị', "Admin console"),
  }[accountHome];
  const plannerEntry = (path = '/planner') => requiresTravelerAccount
    ? { to: '/login', state: { from: path } }
    : { to: path };
  const plannerLabel = requiresTravelerAccount ? t('Đổi tài khoản để lên lịch trình', "Switch accounts to plan a trip") : t('Lên lịch trình', "Plan a trip");
  const heroRef = useRef(null);
  const videoRef = useRef(null);
  const menuRef = useRef(null);
  const reducedMotion = useReducedMotion();
  const heroVisible = useInView(heroRef);
  const [paused, setPaused] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const scrolledRef = useRef(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selected = destinations[selectedIndex];
  const { scrollY } = useScroll();
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const smoothHero = useSpring(scrollYProgress, scrollSpring);
  const mediaY = useTransform(smoothHero, [0, 1], ['0%', '14%']);
  const mediaScale = useTransform(smoothHero, [0, 1], [1, 1.1]);
  const heroY = useTransform(smoothHero, [0, 1], [0, 140]);
  const heroOpacity = useTransform(smoothHero, [0, 0.7], [1, 0]);
  const firstLineX = useTransform(smoothHero, [0, 1], [0, -110]);
  const secondLineX = useTransform(smoothHero, [0, 1], [0, 110]);

  useMotionValueEvent(scrollY, 'change', value => {
    const next = value > 48;
    if (next !== scrolledRef.current) { scrolledRef.current = next; setScrolled(next); }
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const updatePlayback = () => {
      if (paused || reducedMotion || !heroVisible || document.hidden) video.pause();
      else video.play().catch(() => setPaused(true));
    };
    updatePlayback();
    document.addEventListener('visibilitychange', updatePlayback);
    return () => {
      video.pause();
      document.removeEventListener('visibilitychange', updatePlayback);
    };
  }, [paused, reducedMotion, heroVisible]);

  const closeMenu = () => { if (menuRef.current) menuRef.current.open = false; };

  return (
    <div className="landing-page">
      <a className="landing-skip" href="#landing-content">{t("Đến nội dung chính", "Skip to main content")}</a>
      <header className={`landing-header${scrolled ? ' is-scrolled' : ''}`}>
        <Link to="/landing" className="landing-brand" aria-label={t("PlanTravel — Trang chủ", "PlanTravel — Home")}>
          <BrandLogo />
        </Link>
        <nav className="landing-desktop-nav" aria-label={t("Điều hướng chính", "Main navigation")}>
          <a href="#diem-den">{t("Điểm đến", "Destinations")}</a>
          <a href="#lich-trinh">{t("Lịch trình AI", "AI planner")}</a>
          <a href="#dong-hanh">{t("Cùng đồng hành", "Travel together")}</a>
          <Link to="/community">{t("Diễn đàn", "Forum")}</Link>
        </nav>
        <div className="landing-header-actions">
          <PreferenceControls />
          <Link className="landing-login" to={accountHome}>{accountLabel}</Link>
          {!requiresTravelerAccount && <Link className="landing-button landing-header-cta" {...plannerEntry()}>{plannerLabel} <ArrowUpRight size={18} aria-hidden="true" /></Link>}
          <details ref={menuRef} className="landing-mobile-menu" onKeyDown={event => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              closeMenu();
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}>
            <summary aria-label={t("Mở menu điều hướng", "Open navigation menu")}><Menu size={25} aria-hidden="true" /></summary>
            <nav aria-label={t("Điều hướng di động", "Mobile navigation")} onClick={closeMenu}>
              <a href="#diem-den">{t("Điểm đến", "Destinations")}</a>
              <a href="#lich-trinh">{t("Lịch trình AI", "AI planner")}</a>
              <a href="#dong-hanh">{t("Cùng đồng hành", "Travel together")}</a>
              <Link to="/community">{t("Diễn đàn du lịch", "Travel forum")}</Link>
              <Link {...plannerEntry()}>{plannerLabel}</Link>
              <Link to={accountHome}>{accountLabel}</Link>
            </nav>
          </details>
        </div>
      </header>

      <main id="landing-content">
        <section className="landing-hero" ref={heroRef} aria-labelledby="landing-title">
          <motion.div className="landing-hero-media" style={reducedMotion ? undefined : { y: mediaY, scale: mediaScale }}>
            <img className="landing-hero-poster" src="/videos/ha-long-poster.jpg" alt="" width="1920" height="1080" fetchPriority="high" />
            <video ref={videoRef} className={videoFailed ? 'landing-video-failed' : ''}
              poster="/videos/ha-long-poster.jpg"
              muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1}
              onError={() => setVideoFailed(true)}>
              {!reducedMotion && <><source src="/videos/ha-long-mobile.mp4" media="(max-width: 767px)" type="video/mp4" /><source src="/videos/ha-long.mp4" type="video/mp4" /></>}
            </video>
          </motion.div>
          <div className="landing-hero-scrim" />
          <motion.div className="landing-hero-content" style={reducedMotion ? undefined : { y: heroY, opacity: heroOpacity }}>
            <h1 id="landing-title">
              <motion.span className="landing-title-line" style={reducedMotion ? undefined : { x: firstLineX }}><motion.span initial={reducedMotion ? false : { y: '105%' }} animate={{ y: 0 }} transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}>{t("Đi để thấy.", "Go to discover.")}</motion.span></motion.span>
              <motion.span className="landing-title-line" style={reducedMotion ? undefined : { x: secondLineX }}><motion.span initial={reducedMotion ? false : { y: '105%' }} animate={{ y: 0 }} transition={{ duration: 0.95, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}>{t("Đi để nhớ.", "Go to remember.")}</motion.span></motion.span>
            </h1>
            <div className="landing-hero-intro">
              <p>{t("PlanTravel giúp bạn lên lịch trình bằng AI, chọn điểm đến và chuẩn bị chuyến đi cùng bạn bè.", "PlanTravel helps you build itineraries with AI, choose destinations, and get ready to travel with friends.")}</p>
              <Link className="landing-button" {...plannerEntry()}>{plannerLabel} <ArrowUpRight size={21} aria-hidden="true" /></Link>
            </div>
          </motion.div>
          <div className="landing-hero-bottom">
            <a className="landing-discover" href="#diem-den"><span className="landing-down"><ArrowDown size={20} aria-hidden="true" /></span>{t(" Khám phá Việt Nam", " Explore Vietnam")}</a>
            <div className="landing-film-caption"><MapPin size={16} aria-hidden="true" /><span>{t("Vịnh Hạ Long, Việt Nam", "Hạ Long Bay, Vietnam")}</span>
              {!reducedMotion && !videoFailed && <button className="landing-video-toggle" type="button" aria-label={paused ? t('Phát video nền', "Play background video") : t('Tạm dừng video nền', "Pause background video")} aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}</button>}
            </div>
          </div>
        </section>

        <section className="landing-destinations" id="diem-den" aria-labelledby="destinations-title">
          <VietnamJourney destinations={destinations} />
          <div className="landing-destination-gallery landing-section">
          <div className="landing-scroll-words" aria-hidden="true"><p>{t("Dọc miền Việt Nam", "Across Vietnam")}</p></div>
          <div className="landing-destination-grid">
            {destinations.map(destination => (
              <Link {...plannerEntry(plannerLink(destination))} className={`landing-destination landing-destination-${destination.image}`} key={destination.name}>
                <div className="landing-destination-photo landing-photo-reveal"><img src={`/images/destinations/${destination.image}.jpg`} alt={destination.detail + t(' ở ', "in") + destination.name} width="960" height="720" loading="lazy" onError={handleImageError} /><span className="landing-photo-action"><ArrowUpRight size={25} aria-hidden="true" /><span className="landing-sr-only">{plannerLabel} {destination.name}</span></span></div>
                <div className="landing-destination-caption"><div><h3>{destination.name}</h3><p>{destination.detail}</p></div><span>{t(`${destination.days} ngày`, `${destination.days} days`)}</span></div>
              </Link>
            ))}
          </div>
          </div>
        </section>

        <section className="landing-planner landing-section" id="lich-trinh" aria-labelledby="planner-title">
          <div className="landing-planner-copy">
            <h2 id="planner-title" className="landing-reveal">{t("Một ý tưởng.", "One idea.")}<br />{t("Cả hành trình.", "A whole journey.")}</h2>
            <p className="landing-reveal">{t("Bạn chọn nơi muốn đến. AI gợi ý lịch trình theo thời gian, ngân sách và sở thích của bạn. Mỗi điểm dừng đều có thể sửa lại.", "Pick a destination. AI suggests an itinerary for your schedule, budget, and interests. You can edit every stop.")}</p>
            <div className="landing-destination-options" role="group" aria-label={t("Chọn điểm đến để xem lịch trình minh họa", "Choose a destination to preview an itinerary")}>
              {destinations.map((destination, index) => destination.stops && <button type="button" key={destination.name} aria-pressed={selectedIndex === index} onClick={() => setSelectedIndex(index)}>{destination.name}</button>)}
            </div>
            <Link {...plannerEntry(plannerLink(selected))} className="landing-button landing-button-light">{plannerLabel} <ArrowUpRight size={20} aria-hidden="true" /></Link>
            <p className="landing-planner-note">{t("Chọn một điểm đến để xem trước hành trình.", "Choose a destination to preview the trip.")}</p>
          </div>
          <div className="landing-plan-preview landing-photo-reveal" data-ui aria-live="polite" aria-atomic="true">
            <div className="landing-preview-photo"><img key={selected.image} src={`/images/destinations/${selected.image}.jpg`} alt={t(`Khung cảnh ${selected.name}`, `View of ${selected.name}`)} width="960" height="540" loading="lazy" onError={handleImageError} /><div><span>{t("Lịch trình minh họa", "Sample itinerary")}</span><h3>{t(`${selected.name} trong ${selected.days} ngày`, `${selected.name} in ${selected.days} days`)}</h3></div></div>
            <div className="landing-preview-body"><div className="landing-preview-heading"><strong>{t("Ngày đầu tiên", "First day")}</strong><span><MapPin size={14} aria-hidden="true" /> {selected.stops.length}{t(" trải nghiệm", " experiences")}</span></div>
              <ol className="landing-timeline">{selected.stops.map(([time, title, description]) => <li key={title}><time>{time}</time><div><strong>{title}</strong><p>{description}</p></div></li>)}</ol>
              <p className="landing-preview-footnote"><Check size={16} aria-hidden="true" />{t(" Có thể điều chỉnh theo cách bạn thích", " Customize it to suit your trip")}</p>
            </div>
          </div>
        </section>

        <section className="landing-together landing-section" id="dong-hanh" aria-labelledby="together-title">
          <div className="landing-together-intro">
            <h2 id="together-title" className="landing-reveal">{t("Đi cùng nhau.", "Travel together.")}<br />{t("Nhẹ gánh lo.", "Worry less.")}</h2>
            <p>{t("Những điều cần cho chuyến đi, ở cùng một nơi. Để nhóm mình dành nhiều thời gian hơn cho những kỷ niệm.", "Keep everything for your trip in one place so your group can spend more time making memories.")}</p>
            <Link {...plannerEntry('/planner/map')} className="landing-text-link">{requiresTravelerAccount ? t('Đổi tài khoản để lập lịch trên bản đồ', "Switch accounts to plan on the map") : t('Hoặc tự tạo lịch trình trên bản đồ', "Or build your own itinerary on the map")} <ArrowUpRight size={19} aria-hidden="true" /></Link>
          </div>
          <div className="landing-travel-stories">
            <article className="landing-travel-story"><div className="landing-story-photo landing-photo-reveal"><img src="/images/destinations/hoi-an.jpg" alt={t("Những ngôi nhà cổ bên dòng sông ở Hội An", "Old houses along the river in Hội An")} width="960" height="720" loading="lazy" onError={handleImageError} /></div><div className="landing-reveal"><h3>{t("Đi cùng nhau, dễ hơn.", "Group travel made easier.")}</h3><p>{t("Mời bạn bè vào chuyến đi, chia sẻ lịch trình và trò chuyện cùng nhóm. Mọi người đều biết điểm hẹn tiếp theo.", "Invite friends, share your itinerary, and chat with your group. Everyone knows where to meet next.")}</p></div></article>
            <article className="landing-travel-story"><div className="landing-story-photo landing-photo-reveal"><img src="/images/destinations/phu-quoc.jpg" alt={t("Bờ cát trắng và hàng dừa bên biển Phú Quốc", "White sand and palms along the coast of Phú Quốc")} width="960" height="720" loading="lazy" onError={handleImageError} /></div><div className="landing-reveal"><h3>{t("Sẵn sàng từ trước lúc đi.", "Get ready before you go.")}</h3><p>{t("Theo dõi ngân sách, chia các khoản chi và chuẩn bị danh sách hành lý. Bớt những lần hỏi “ai mang gì, ai trả nhé?”.", "Track the budget, split expenses, and make a packing list. Spend less time asking who brings what and who pays.")}</p></div></article>
          </div>
        </section>

        <ClosingScene plannerEntry={plannerEntry()} plannerLabel={plannerLabel} />
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-top"><Link to="/" className="landing-brand"><Compass size={27} strokeWidth={1.6} aria-hidden="true" /><span>{t("Hẹn ở một hành trình mới.", "See you on the next adventure.")}</span></Link><nav aria-label={t("Liên kết cuối trang", "Footer links")}><a href="#diem-den">{t("Điểm đến", "Destinations")}</a><a href="/images/credits.html">{t("Nguồn ảnh", "Photo credits")}</a><Link to={accountHome}>{accountLabel}</Link></nav></div>
        <div className="landing-footer-wordmark" aria-hidden="true">PlanTravel</div>
        <div className="landing-footer-bottom"><span>© {new Date().getFullYear()} PlanTravel</span><span>{t("Lên kế hoạch. Cùng nhau đi.", "Make a plan. Go together.")}</span></div>
      </footer>
    </div>
  );
}
