import { usePreferences } from '../../context/PreferencesContext';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Search, MapPin, Loader2 } from 'lucide-react';
import { searchTripPlaces } from '../../services/tripPlaceSearch';
import './PlaceSearch.css';

export default function PlaceSearch({ onSelect, context = '', placeholder: providedPlaceholder, searchPlaces = searchTripPlaces }) {
  const { t } = usePreferences();
  const placeholder = providedPlaceholder ?? t('Nhập điểm đến…', 'Enter a destination…');
  const listId = useId();
  const inputRef = useRef(null);
  const containerRef = useRef(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [request, setRequest] = useState(0);
  const close = useCallback(() => { setOpen(false); setLoading(false); setActive(-1); }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = event => { if (!containerRef.current?.contains(event.target)) close(); };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [close, open]);

  useEffect(() => {
    if (!open || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const places = await searchPlaces(query, context, controller.signal);
        if (controller.signal.aborted) return;
        setResults(places); setActive(-1);
        setMessage(places.length ? '' : t('Chưa tìm thấy địa điểm. Thử tên cụ thể hơn.', "No places found. Try a more specific name."));
      } catch (error) {
        if (!controller.signal.aborted) setMessage(error.message || t('Không thể tìm kiếm. Hãy thử lại.', "Search failed. Try again."));
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, context, open, request, searchPlaces, t]);
  const expanded = open && results.length > 0;
  useEffect(() => {
    if (expanded && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, expanded, listId]);

  const select = place => { inputRef.current?.focus({ preventScroll: true }); close(); setQuery(place.name); setMessage(''); onSelect(place); };
  return <div className="trip-place-search" ref={containerRef}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }}>
    <form onSubmit={event => {
      event.preventDefault();
      if (!open) { setResults([]); setMessage(''); }
      setOpen(true);
      setRequest(value => value + 1);
    }}>
      <Search size={17} />
      <input ref={inputRef} aria-label={placeholder} role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId} aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off" placeholder={placeholder} value={query} onChange={event => { setQuery(event.target.value); setOpen(true); setLoading(false); setResults([]); setActive(-1); setMessage(''); }}
        onKeyDown={event => {
          if (event.key === 'Escape' && open) { event.stopPropagation(); close(); }
          if (expanded && event.key === 'ArrowDown') { event.preventDefault(); setActive(index => (index + 1) % results.length); }
          if (expanded && event.key === 'ArrowUp') { event.preventDefault(); setActive(index => index <= 0 ? results.length - 1 : index - 1); }
          if (open && event.key === 'Enter' && active >= 0 && results[active]) { event.preventDefault(); select(results[active]); }
        }} />
      <button type="submit" aria-label={t("Tìm địa điểm", "Find a place")} disabled={loading || query.trim().length < 2}>{loading ? <Loader2 size={17} className="animate-spin" /> : t('Tìm', "Search")}</button>
    </form>
    {open && message && <p role="status">{message}</p>}
    <ul id={listId} role="listbox" aria-label={t("Kết quả tìm địa điểm", "Place search results")} data-open={expanded} inert={!expanded}>{results.map((place, index) => <li key={place.id} id={`${listId}-${index}`} role="option" aria-selected={active === index}><button type="button" tabIndex={-1} onClick={() => select(place)}><MapPin size={17} /><span><strong>{place.name}</strong><small>{place.address || place.region || t('Chưa có địa chỉ', "Address unavailable")}</small></span></button></li>)}</ul>
  </div>;
}
