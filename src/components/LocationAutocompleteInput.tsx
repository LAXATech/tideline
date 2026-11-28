import React, { useEffect, useRef, useState } from 'react';
import { Loader2, LocateFixed, MapPin } from 'lucide-react';

interface PhotonProperties {
  name?: string;
  street?: string;
  city?: string;
  town?: string;
  village?: string;
  county?: string;
  state?: string;
  country?: string;
}

interface PhotonFeature {
  properties?: PhotonProperties;
  geometry?: {
    coordinates?: [number, number];
  };
}

interface PlaceSuggestion {
  id: string;
  primary: string;
  secondary: string;
  fullLabel: string;
}

interface LocationAutocompleteInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  dropdownDirection?: 'down' | 'up';
}

function formatPhotonFeature(feature: PhotonFeature, idx: number): PlaceSuggestion | null {
  const p = feature.properties;
  if (!p) return null;

  const locality = p.city || p.town || p.village || '';
  const rawParts = [p.name || p.street || locality, locality, p.state, p.country]
    .map((part) => (part || '').trim())
    .filter(Boolean);

  const uniqueParts: string[] = [];
  for (const part of rawParts) {
    if (!uniqueParts.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      uniqueParts.push(part);
    }
  }

  if (uniqueParts.length === 0) return null;

  const primary = uniqueParts[0];
  const secondary = uniqueParts.slice(1).join(', ');
  const fullLabel = uniqueParts.join(', ');
  const coords = feature.geometry?.coordinates?.join(',') || '';

  return {
    id: `${fullLabel}-${coords}-${idx}`,
    primary,
    secondary,
    fullLabel,
  };
}

const PLACE_CACHE = new Map<string, PlaceSuggestion[]>();
const MAX_CACHE_ENTRIES = 100;

function setPlaceCache(key: string, items: PlaceSuggestion[]) {
  if (PLACE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = PLACE_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      PLACE_CACHE.delete(oldestKey);
    }
  }
  PLACE_CACHE.set(key, items);
}

export const LocationAutocompleteInput: React.FC<LocationAutocompleteInputProps> = ({
  id,
  value,
  onChange,
  placeholder = 'Type a beach, harbor, city, or spot…',
  required = false,
  dropdownDirection = 'down',
}) => {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchRef = useRef(false);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const q = value.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    const cacheKey = q.toLowerCase();
    const cached = PLACE_CACHE.get(cacheKey);
    if (cached) {
      setSuggestions(cached);
      setLoading(false);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error('Geocoder unavailable');
        const json = (await res.json()) as { features?: PhotonFeature[] };
        const formatted = (json.features || [])
          .map((f, idx) => formatPhotonFeature(f, idx))
          .filter((item): item is PlaceSuggestion => item !== null);
        setPlaceCache(cacheKey, formatted);
        setSuggestions(formatted);
        setActiveIndex(-1);
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [value]);

  const handleSelect = (item: PlaceSuggestion) => {
    skipNextFetchRef.current = true;
    onChange(item.fullLabel);
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          setLocating(false);
          setLocationError('Location coordinates were invalid. Search for a place instead.');
          return;
        }
        try {
          const res = await fetch(
            `https://photon.komoot.io/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`,
            { signal: AbortSignal.timeout(8000) }
          );
          if (res.ok) {
            const json = (await res.json()) as { features?: PhotonFeature[] };
            const first = json.features?.[0] ? formatPhotonFeature(json.features[0], 0) : null;
            if (first) {
              skipNextFetchRef.current = true;
              onChange(first.fullLabel);
              setOpen(false);
              return;
            }
          }
          setLocationError('Could not resolve your current location. Search for a place instead.');
        } catch {
          setLocationError('Could not resolve your current location. Search for a place instead.');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setLocationError('Location access was unavailable. Search for a place instead.');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      handleSelect(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const showDropdown = open && value.trim().length >= 2 && (loading || suggestions.length > 0);

  return (
    <div ref={containerRef} className="location-autocomplete">
      <div className="location-input-row">
        <div className="search-input-wrap" style={{ flex: 1 }}>
          <MapPin size={15} />
          <input
            id={id}
            className="input-field"
            style={{ width: '100%', paddingLeft: 34 }}
            maxLength={200}
            required={required}
            autoComplete="off"
            placeholder={placeholder}
            value={value}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            onChange={(e) => {
              onChange(e.target.value);
              setOpen(true);
            }}
          />
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          title="Use current location"
          aria-label="Use current location"
        >
          {locating ? <Loader2 size={14} className="spin" /> : <LocateFixed size={14} />}
          <span>{locating ? 'Locating…' : 'GPS'}</span>
        </button>
      </div>

      {locationError && <div className="form-hint" role="status">{locationError}</div>}
      <div className="form-hint">
        Search text, and GPS coordinates if you choose GPS, are sent to Photon for place lookup.
      </div>

      {showDropdown && (
        <div
          className={`location-dropdown ${dropdownDirection === 'up' ? 'drop-up' : ''}`}
          role="listbox"
          aria-label="Place suggestions"
        >
          {loading && suggestions.length === 0 ? (
            <div className="location-option-empty">Searching places…</div>
          ) : (
            suggestions.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`location-option ${idx === activeIndex ? 'active' : ''}`}
                onClick={() => handleSelect(item)}
              >
                <MapPin size={14} />
                <div style={{ minWidth: 0 }}>
                  <div className="location-option-main">{item.primary}</div>
                  {item.secondary && <div className="location-option-sub">{item.secondary}</div>}
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
