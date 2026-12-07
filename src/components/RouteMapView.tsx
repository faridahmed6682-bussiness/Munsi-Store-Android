import React, { useEffect, useRef, useState, useMemo } from 'react';
import L from 'leaflet';
import {
  MapPin,
  Navigation as NavIcon,
  Phone,
  Store,
  DollarSign,
  Search,
  Layers,
  Compass,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  LocateFixed,
  Radio,
  Play,
  Pause,
  Bike,
  Footprints,
  Target,
  Eye,
  Volume2,
  VolumeX,
  CornerUpLeft,
  CornerUpRight,
  MoveUp,
  List,
  X,
  Maximize2,
  Minimize2,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { Shop, PaymentMethod, Route } from '../types';
import { parseBanglaNumber, normalizeBanglaDigits, openExternalLinkSafe } from '../lib/storage';
import {
  createCachedTileLayer,
  getCachedTileCount,
  clearTileCache,
  MAPTILER_OUTDOOR_URL,
  OSM_FALLBACK_URL,
  ESRI_SATELLITE_URL,
  ESRI_LABELS_URL,
} from '../utils/mapTileCache';

// ----------------------------------------------------------------------------
// Leaflet Safety Patch: Prevent 'Cannot read properties of undefined (reading _leaflet_pos)'
// Occurs when Leaflet updates positions/animations while a container or element is detaching
// ----------------------------------------------------------------------------
if (typeof window !== 'undefined' && L && L.DomUtil) {
  const originalGetPosition = L.DomUtil.getPosition;
  L.DomUtil.getPosition = function (el: any) {
    if (!el || typeof el !== 'object') {
      return new L.Point(0, 0);
    }
    try {
      return originalGetPosition.call(L.DomUtil, el);
    } catch {
      return new L.Point(0, 0);
    }
  };

  const originalSetPosition = L.DomUtil.setPosition;
  L.DomUtil.setPosition = function (el: any, point: any) {
    if (!el || typeof el !== 'object') return;
    try {
      originalSetPosition.call(L.DomUtil, el, point);
    } catch {
      // safe fallback
    }
  };
}

export interface NavigationTurnStep {
  id: string;
  instruction: string;
  modifier: string; // 'left' | 'right' | 'slight-left' | 'slight-right' | 'straight' | 'uturn' | 'arrive'
  distanceMeters: number;
  roadName: string;
  lat: number;
  lng: number;
}

// Escape plain text before injecting into Leaflet HTML pin template
const escapeHtml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Gentle audio chime (plays only when user explicitly unmutes voice guidance)
const playTurnChime = (isMuted = true) => {
  if (isMuted || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // ignore audio block
  }
};

// Bengali speech synthesis for turn-by-turn guidance (muted by default; speaks when unmuted)
const speakInstruction = (text: string, isMuted = true) => {
  if (isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'bn-BD';
    utter.rate = 1.0;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech error
  }
};

// Maneuver Turn Arrow Icon helper
const renderManeuverIcon = (modifier: string, className = 'w-7 h-7 text-white') => {
  if (modifier === 'arrive') {
    return <CheckCircle2 className={`${className} text-emerald-300`} />;
  }
  if (modifier.includes('left')) {
    return <CornerUpLeft className={className} />;
  }
  if (modifier.includes('right')) {
    return <CornerUpRight className={className} />;
  }
  if (modifier.includes('uturn')) {
    return <CornerUpLeft className={`${className} rotate-180`} />;
  }
  return <MoveUp className={className} />;
};

interface RouteMapViewProps {
  shops: Shop[];
  routes?: Route[];
  targetShopId?: string | null;
  onClearTargetShop?: () => void;
  onSelectShopForOrder: (shopId: string) => void;
  onRecordDuePayment: (shopId: string, amount: number, method: PaymentMethod, notes?: string) => void;
  onUpdateShopCoordinates?: (shopId: string, lat: number, lng: number) => void;
}

// Known route coordinates in Gaibandha & Palashbari region for shops without exact GPS pins
const KNOWN_ROUTE_COORDS: Record<string, [number, number]> = {
  'পলাশবাড়ী': [25.2847, 89.3456],
  'পলাশবাড়ী': [25.2847, 89.3456],
  'গাইবান্ধা সদর': [25.3297, 89.5430],
  'গাইবান্ধা': [25.3297, 89.5430],
  'তুলসীঘাট': [25.3112, 89.4765],
  'তুলসীঘাট- ঠোলভাঙ্গা': [25.3112, 89.4765],
  'হাসনেরপাড়া': [25.3050, 89.4900],
  'গোবিন্দগঞ্জ': [25.1325, 89.3878],
  'সাদুল্লাপুর': [25.3833, 89.4667],
  'সুন্দরগঞ্জ': [25.5564, 89.5194],
  'ফুলছড়ি': [25.1900, 89.6200],
};

function getRouteCenterCoords(routeName?: string): [number, number] {
  if (!routeName || routeName === 'all') return [25.3050, 89.4500];
  const clean = routeName.replace(/রুট/g, '').trim();
  for (const [key, coords] of Object.entries(KNOWN_ROUTE_COORDS)) {
    if (clean.includes(key) || key.includes(clean)) {
      return coords;
    }
  }
  return [25.2847, 89.3456];
}

function hasValidCoords(lat?: number | null, lng?: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    !isNaN(lat) &&
    !isNaN(lng) &&
    (lat !== 0 || lng !== 0)
  );
}

function getShopCoordinates(shop: Shop, index = 0): [number, number] {
  if (hasValidCoords(shop.lat, shop.lng)) {
    return [shop.lat as number, shop.lng as number];
  }
  const [baseLat, baseLng] = getRouteCenterCoords(shop.routeArea);
  const key = shop.id || shop.name || String(index);
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const angle = ((hash % 360) * Math.PI) / 180;
  const radius = 0.0012 * ((hash % 5) + 1);
  return [
    Number((baseLat + Math.cos(angle) * radius).toFixed(6)),
    Number((baseLng + Math.sin(angle) * radius).toFixed(6)),
  ];
}

// Calculate distance between two coordinates in km
function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Radius of the Earth in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Calculate compass bearing from point 1 to point 2 in degrees (0 = North, 90 = East)
function calculateBearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.cos(dLon);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

// Convert bearing degrees to Bengali compass direction name
function getCompassDirectionName(deg: number): string {
  const directions = [
    'উত্তর (North)',
    'উত্তর-পূর্ব (NE)',
    'পূর্ব (East)',
    'দক্ষিণ-পূর্ব (SE)',
    'দক্ষিণ (South)',
    'দক্ষিণ-পশ্চিম (SW)',
    'পশ্চিম (West)',
    'উত্তর-পশ্চিম (NW)',
  ];
  const index = Math.round(deg / 45) % 8;
  return directions[index];
}

export const RouteMapView: React.FC<RouteMapViewProps> = ({
  shops,
  routes: configuredRoutes = [],
  targetShopId = null,
  onClearTargetShop,
  onSelectShopForOrder,
  onRecordDuePayment,
  onUpdateShopCoordinates,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const routePolylineRef = useRef<L.Polyline | null>(null);

  const [selectedRoute, setSelectedRoute] = useState<string>('all');
  const [dueFilter, setDueFilter] = useState<'ALL' | 'DUE' | 'PAID'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const selectedShop = useMemo(
    () => shops.find((s) => s.id === selectedShopId) || null,
    [shops, selectedShopId]
  );
  const [directionDistanceText, setDirectionDistanceText] = useState<string | null>(null);

  // Map layer type: MapTiler Outdoor v4 (with Tile Caching) vs Free Satellite vs Street Map
  const [mapLayerType, setMapLayerType] = useState<'outdoor' | 'satellite' | 'streets'>('outdoor');
  const [cachedTileCount, setCachedTileCount] = useState<number>(0);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const labelsTileLayerRef = useRef<L.TileLayer | null>(null);
  const routeCoordinatesRef = useRef<[number, number][]>([]);
  const lastNavigatedTargetIdRef = useRef<string | null>(null);
  const pendingTargetShopRef = useRef<{ shop: Shop; activateTurnByTurn: boolean } | null>(null);
  const lastAutoFitRouteRef = useRef<string | null>(null);
  const hasInitialFitRef = useRef<boolean>(false);

  // 2-Second Live Navigation & Direction tracking
  const [isLiveTracking, setIsLiveTracking] = useState<boolean>(true);
  const [autoFollow, setAutoFollow] = useState<boolean>(true);
  const [liveDistanceMeters, setLiveDistanceMeters] = useState<number | null>(null);
  const [liveSpeedKmh, setLiveSpeedKmh] = useState<number>(0);
  const [liveHeadingDeg, setLiveHeadingDeg] = useState<number | null>(null);
  const liveIntervalRef = useRef<any>(null);
  const watchIdRef = useRef<number | null>(null);
  const gpsInFlightRef = useRef<boolean>(false);
  const lastPannedCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  // Turn-by-Turn GPS Navigation Mode (Driver Mode)
  const [isTurnByTurnActive, setIsTurnByTurnActive] = useState<boolean>(false);
  const [isBottomCardMinimized, setIsBottomCardMinimized] = useState<boolean>(false);
  const [isFullScreenMap, setIsFullScreenMap] = useState<boolean>(false);
  const [turnSteps, setTurnSteps] = useState<NavigationTurnStep[]>([]);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [isVoiceMuted, setIsVoiceMuted] = useState<boolean>(true);
  const [showStepsModal, setShowStepsModal] = useState<boolean>(false);
  const [isRoutingLoading, setIsRoutingLoading] = useState<boolean>(false);
  const hasAnnouncedArrivalRef = useRef<boolean>(false);

  // User live geolocation
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isUpdatingGPS, setIsUpdatingGPS] = useState<boolean>(false);

  // Due collection modal inside map
  const [isDueModalOpen, setIsDueModalOpen] = useState<boolean>(false);
  const [dueAmount, setDueAmount] = useState<string>('');
  const [dueMethod, setDueMethod] = useState<PaymentMethod>('CASH');
  const [dueNotes, setDueNotes] = useState<string>('');
  const [dueError, setDueError] = useState<string | null>(null);

  // Refs for fresh state inside asynchronous GPS callbacks & timers
  const autoFollowRef = useRef<boolean>(autoFollow);
  autoFollowRef.current = autoFollow;
  const selectedShopRef = useRef<Shop | null>(selectedShop);
  selectedShopRef.current = selectedShop;
  const userLocationRef = useRef<{ lat: number; lng: number } | null>(userLocation);
  userLocationRef.current = userLocation;
  const liveHeadingRef = useRef<number | null>(liveHeadingDeg);
  liveHeadingRef.current = liveHeadingDeg;
  const isTurnByTurnActiveRef = useRef<boolean>(isTurnByTurnActive);
  isTurnByTurnActiveRef.current = isTurnByTurnActive;
  const turnStepsRef = useRef<NavigationTurnStep[]>(turnSteps);
  turnStepsRef.current = turnSteps;
  const currentStepIndexRef = useRef<number>(currentStepIndex);
  currentStepIndexRef.current = currentStepIndex;
  const isVoiceMutedRef = useRef<boolean>(isVoiceMuted);
  isVoiceMutedRef.current = isVoiceMuted;

  // Filter routes
  const routes = useMemo(() => {
    const set = new Set<string>();
    if (configuredRoutes && configuredRoutes.length > 0) {
      configuredRoutes.forEach((r) => {
        if (r?.banglaName?.trim()) set.add(r.banglaName.trim());
      });
    }
    shops.forEach((s) => {
      if (s?.routeArea?.trim()) set.add(s.routeArea.trim());
    });
    return Array.from(set);
  }, [shops, configuredRoutes]);

  // Route + search filtered shops (with Bangla digit normalization)
  const routeAndSearchMatchedShops = useMemo(() => {
    const q = (searchQuery || '').trim().toLowerCase();
    const qNorm = normalizeBanglaDigits(q);
    const selRoute = selectedRoute.trim();
    return shops.filter((s) => {
      if (!s) return false;
      const sRoute = (s.routeArea || '').trim();
      const matchRoute = selectedRoute === 'all' || sRoute === selRoute;
      const matchSearch =
        q === '' ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.ownerName || '').toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        normalizeBanglaDigits(s.phone || '').includes(qNorm) ||
        (s.address || '').toLowerCase().includes(q) ||
        sRoute.toLowerCase().includes(q);
      return matchRoute && matchSearch;
    });
  }, [shops, selectedRoute, searchQuery]);

  const dueFilterCounts = useMemo(() => {
    let due = 0;
    let paid = 0;
    routeAndSearchMatchedShops.forEach((s) => {
      if ((Number(s.previousDue) || 0) > 0) due += 1;
      else paid += 1;
    });
    return {
      all: routeAndSearchMatchedShops.length,
      due,
      paid,
    };
  }, [routeAndSearchMatchedShops]);

  // Filtered shops
  const filteredShops = useMemo(() => {
    return routeAndSearchMatchedShops.filter((s) => {
      const due = Number(s.previousDue) || 0;
      if (dueFilter === 'DUE') return due > 0;
      if (dueFilter === 'PAID') return due <= 0;
      return true;
    });
  }, [routeAndSearchMatchedShops, dueFilter]);

  // Consistent coordinate lookup across markers, lists, and directions
  const shopCoordsMap = useMemo(() => {
    const map = new Map<string, { coords: [number, number]; isExact: boolean }>();
    shops.forEach((s, idx) => {
      map.set(s.id, {
        coords: getShopCoordinates(s, idx),
        isExact: hasValidCoords(s.lat, s.lng),
      });
    });
    return map;
  }, [shops]);

  const resolveCoordsForShop = (shop: Shop): [number, number] => {
    return shopCoordsMap.get(shop.id)?.coords || getShopCoordinates(shop, 0);
  };

  // Nearest shops sorted by distance if user location is known
  const nearestShops = useMemo(() => {
    if (!userLocation) return [];
    return filteredShops
      .map((s) => {
        const entry = shopCoordsMap.get(s.id);
        const [resolvedLat, resolvedLng] = entry ? entry.coords : getShopCoordinates(s, 0);
        const isExactGps = entry ? entry.isExact : hasValidCoords(s.lat, s.lng);
        return {
          ...s,
          distanceKm: calculateDistanceKm(userLocation.lat, userLocation.lng, resolvedLat, resolvedLng),
          isApproxCoords: !isExactGps,
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [filteredShops, userLocation, shopCoordsMap]);

  // Initialize Map
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    if (!mapInstanceRef.current) {
      // Default to Gaibandha-Palashbari hub center
      const map = L.map(container, {
        center: [25.3050, 89.4500],
        zoom: 12,
        zoomControl: false,
      });

      // Default MapTiler Outdoor v4 with Tile Caching enabled (saves API requests)
      const baseLayer = createCachedTileLayer(MAPTILER_OUTDOOR_URL, {
        fallbackUrl: OSM_FALLBACK_URL,
        attribution: '&copy; MapTiler &copy; OpenStreetMap contributors',
        maxZoom: 19,
        enableTileCaching: true,
      }).addTo(map);
      baseTileLayerRef.current = baseLayer;
      getCachedTileCount().then(setCachedTileCount);

      // Custom zoom control in bottom-right
      L.control.zoom({ position: 'bottomright' }).addTo(map);

      const markersGroup = L.layerGroup().addTo(map);
      markersLayerRef.current = markersGroup;
      mapInstanceRef.current = map;

      // When user manually drags the map, pause auto-follow camera
      map.on('dragstart', () => {
        setAutoFollow(false);
      });

      // When user taps on map, minimize card so the route and map are fully visible
      map.on('click', () => {
        setIsBottomCardMinimized(true);
      });
    }

    // Ensure Leaflet measures the final rendered container size cleanly on mobile/flex layouts
    const t1 = setTimeout(() => mapInstanceRef.current?.invalidateSize({ animate: false }), 100);
    const t2 = setTimeout(() => mapInstanceRef.current?.invalidateSize({ animate: false }), 350);
    const t3 = setTimeout(() => mapInstanceRef.current?.invalidateSize({ animate: false }), 900);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        mapInstanceRef.current?.invalidateSize({ animate: false });
      });
      resizeObserver.observe(container);
    }

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      resizeObserver?.disconnect();
      // Map cleanup on unmount: stop animations and safely purge layer refs
      const map = mapInstanceRef.current;
      if (map) {
        try {
          map.stop();
        } catch {}
        try {
          if (markersLayerRef.current) {
            markersLayerRef.current.clearLayers();
          }
          if (userMarkerRef.current) {
            userMarkerRef.current.remove();
            userMarkerRef.current = null;
          }
          if (routePolylineRef.current) {
            routePolylineRef.current.remove();
            routePolylineRef.current = null;
          }
          map.remove();
        } catch {}
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Invalidate map size whenever fullscreen, turn-by-turn, layer or card minimize state changes
  useEffect(() => {
    if (mapInstanceRef.current) {
      const timer = setTimeout(() => {
        mapInstanceRef.current?.invalidateSize({ animate: false });
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [isFullScreenMap, isTurnByTurnActive, isBottomCardMinimized, mapLayerType]);

  // Switch Tile Layer between MapTiler Outdoor v4, Free Satellite and Street Map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    // Remove existing tile layers
    if (baseTileLayerRef.current) {
      map.removeLayer(baseTileLayerRef.current);
      baseTileLayerRef.current = null;
    }
    if (labelsTileLayerRef.current) {
      map.removeLayer(labelsTileLayerRef.current);
      labelsTileLayerRef.current = null;
    }

    if (mapLayerType === 'satellite') {
      // Free Esri World Imagery Satellite Tiles - Shows real roofs, buildings, trees and houses
      const satLayer = createCachedTileLayer(ESRI_SATELLITE_URL, {
        attribution: '&copy; Esri & Earthstar Geographics',
        maxZoom: 19,
        enableTileCaching: true,
      }).addTo(map);
      baseTileLayerRef.current = satLayer;

      // Overlay road & place labels on top of satellite
      const labelLayer = createCachedTileLayer(ESRI_LABELS_URL, {
        attribution: '&copy; Esri World Labels',
        maxZoom: 19,
        enableTileCaching: true,
      }).addTo(map);
      labelsTileLayerRef.current = labelLayer;
    } else if (mapLayerType === 'streets') {
      // Free OpenStreetMap Standard
      const streetLayer = createCachedTileLayer(OSM_FALLBACK_URL, {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
        enableTileCaching: true,
      }).addTo(map);
      baseTileLayerRef.current = streetLayer;
    } else {
      // MapTiler Outdoor v4 with Tile Caching (Default - contours, hiking paths, clear roads)
      const outdoorLayer = createCachedTileLayer(MAPTILER_OUTDOOR_URL, {
        fallbackUrl: OSM_FALLBACK_URL,
        attribution: '&copy; MapTiler &copy; OpenStreetMap contributors',
        maxZoom: 19,
        enableTileCaching: true,
      }).addTo(map);
      baseTileLayerRef.current = outdoorLayer;
    }

    getCachedTileCount().then(setCachedTileCount);
  }, [mapLayerType]);

  // Update Markers when filteredShops change (preserve zoom unless route changed or initial load)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const bounds: L.LatLngTuple[] = [];

    filteredShops.forEach((shop) => {
      const entry = shopCoordsMap.get(shop.id);
      const [lat, lng] = entry ? entry.coords : getShopCoordinates(shop, 0);
      const isExactGps = entry ? entry.isExact : hasValidCoords(shop.lat, shop.lng);

      bounds.push([lat, lng]);

      const shopDue = Number(shop.previousDue) || 0;
      const isHighDue = shopDue > 6000;
      const hasDue = shopDue > 0;
      const pinColor = isHighDue ? '#e11d48' : hasDue ? '#f59e0b' : '#059669';
      const badgeText = hasDue
        ? shopDue >= 1000
          ? `৳${(shopDue / 1000).toFixed(0)}k`
          : `৳${shopDue}`
        : '✓';
      const safeName = shop.name || 'দোকান';
      const shortName = escapeHtml(safeName.length > 14 ? `${safeName.slice(0, 14)}...` : safeName);
      const borderStyle = isExactGps ? '2px solid white' : '2px dashed rgba(255,255,255,0.92)';
      const approxPrefix = isExactGps ? '' : '<span style="opacity:0.85;margin-right:1px;">~</span>';

      const customIcon = L.divIcon({
        className: 'custom-shop-pin',
        html: `
          <div style="
            position: relative;
            transform: translate(-50%, -100%);
            display: flex;
            flex-direction: column;
            align-items: center;
            cursor: pointer;
            opacity: ${isExactGps ? '1' : '0.92'};
          ">
            <div style="
              background: ${pinColor};
              color: white;
              font-weight: 800;
              font-size: 11px;
              padding: 4px 8px;
              border-radius: 12px;
              box-shadow: 0 4px 10px rgba(0,0,0,0.3);
              border: ${borderStyle};
              white-space: nowrap;
              display: flex;
              align-items: center;
              gap: 4px;
            ">
              <span>${approxPrefix}${shortName}</span>
              <span style="background: rgba(0,0,0,0.25); padding: 1px 4px; border-radius: 6px; font-size: 10px;">${badgeText}</span>
            </div>
            <div style="
              width: 0;
              height: 0;
              border-left: 6px solid transparent;
              border-right: 6px solid transparent;
              border-top: 8px solid ${pinColor};
            "></div>
          </div>
        `,
        iconSize: [30, 42],
        iconAnchor: [15, 42],
      });

      const marker = L.marker([lat, lng], { icon: customIcon });

      marker.on('click', () => {
        setSelectedShopId(shop.id);
        map.panTo([lat, lng], { animate: true });
      });

      marker.addTo(layer);
    });

    const routeChanged = lastAutoFitRouteRef.current !== selectedRoute;
    const shouldAutoFit = (!hasInitialFitRef.current || routeChanged) && !selectedShopRef.current;

    if (shouldAutoFit) {
      if (bounds.length > 0) {
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
        hasInitialFitRef.current = true;
      } else if (selectedRoute !== 'all') {
        const routeCoords = getRouteCenterCoords(selectedRoute);
        map.setView(routeCoords, 14, { animate: true });
      }
      lastAutoFitRouteRef.current = selectedRoute;
    }
  }, [filteredShops, selectedRoute, shopCoordsMap]);

  const applyUserLocationOnMap = (latitude: number, longitude: number, speedKm = 0, shouldCenter = false) => {
    const nextOrigin = { lat: latitude, lng: longitude };
    userLocationRef.current = nextOrigin;
    setUserLocation(nextOrigin);
    setLiveSpeedKmh(speedKm);

    const map = mapInstanceRef.current;
    if (map && mapContainerRef.current) {
      try {
        const headingRotation = typeof liveHeadingRef.current === 'number' ? liveHeadingRef.current : 0;

        if (userMarkerRef.current) {
          userMarkerRef.current.setLatLng([latitude, longitude]);
          const markerEl = userMarkerRef.current.getElement();
          if (markerEl) {
            const rotator = markerEl.querySelector('.user-arrow-rotator') as HTMLElement | null;
            if (rotator) {
              rotator.style.transform = `rotate(${headingRotation}deg)`;
            }
            const speedPill = markerEl.querySelector('.user-speed-pill') as HTMLElement | null;
            if (speedPill) {
              if (speedKm > 2) {
                speedPill.textContent = `${speedKm} km/h`;
                speedPill.style.display = 'block';
              } else {
                speedPill.style.display = 'none';
              }
            }
          }
        } else {
          const userIcon = L.divIcon({
            className: 'user-live-pin',
            html: `
              <div style="
                position: relative;
                width: 38px;
                height: 38px;
                display: flex;
                align-items: center;
                justify-content: center;
                transform: translate(-50%, -50%);
              ">
                <div style="
                  position: absolute;
                  inset: -4px;
                  border-radius: 50%;
                  border: 2px solid #10b981;
                  animation: ping 1.8s cubic-bezier(0, 0, 0.2, 1) infinite;
                "></div>
                <div class="user-arrow-rotator" style="
                  width: 32px;
                  height: 32px;
                  background: #059669;
                  border: 2.5px solid white;
                  border-radius: 50%;
                  box-shadow: 0 4px 14px rgba(5, 150, 105, 0.7);
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  transform: rotate(${headingRotation}deg);
                  transition: transform 0.4s ease;
                ">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="white" stroke="white" stroke-width="1.5">
                    <path d="M12 2L19 21L12 17L5 21L12 2Z" />
                  </svg>
                </div>
                <div class="user-speed-pill" style="display: ${speedKm > 2 ? 'block' : 'none'}; position: absolute; bottom: -12px; background: #111827; color: #34d399; font-size: 9px; font-weight: 800; padding: 1px 4px; border-radius: 4px; white-space: nowrap; border: 1px solid #059669;">${speedKm} km/h</div>
              </div>
            `,
            iconSize: [38, 38],
            iconAnchor: [19, 19],
          });

          const marker = L.marker([latitude, longitude], { icon: userIcon }).addTo(map);
          marker.bindPopup('<b>আপনার বর্তমান অবস্থান (Live GPS)</b>');
          userMarkerRef.current = marker;
        }

        const prevPan = lastPannedCoordsRef.current;
        const movedMeters = prevPan
          ? calculateDistanceKm(prevPan.lat, prevPan.lng, latitude, longitude) * 1000
          : 999;

        if (shouldCenter || (autoFollowRef.current && selectedShopRef.current && movedMeters >= 8)) {
          map.panTo([latitude, longitude], { animate: true });
          lastPannedCoordsRef.current = nextOrigin;
        }
      } catch {
        // Silently skip if map is currently detaching
      }
    }

    // Auto-launch turn-by-turn navigation as soon as pending shop receives first GPS fix (passes nextOrigin to avoid stale closure)
    if (pendingTargetShopRef.current) {
      const pending = pendingTargetShopRef.current;
      pendingTargetShopRef.current = null;
      const [fLat, fLng] = resolveCoordsForShop(pending.shop);
      drawDirectionRoute({ ...pending.shop, lat: fLat, lng: fLng }, pending.activateTurnByTurn, nextOrigin);
    }

    // Auto-update live distance and direction polyline if a shop is currently active
    const currentSelectedShop = selectedShopRef.current;
    if (currentSelectedShop) {
      const [sLat, sLng] = resolveCoordsForShop(currentSelectedShop);
      const distKm = calculateDistanceKm(latitude, longitude, sLat, sLng);
      const meters = Math.round(distKm * 1000);
      setLiveDistanceMeters(meters);
      const text = meters < 1000 ? `${meters} মিটার` : `${distKm.toFixed(2)} কিমি`;
      setDirectionDistanceText(text);

      const bearing = calculateBearingDegrees(latitude, longitude, sLat, sLng);
      liveHeadingRef.current = bearing;
      setLiveHeadingDeg(bearing);

      // Update arrow rotation immediately with fresh bearing
      const markerEl = userMarkerRef.current?.getElement();
      const rotator = markerEl?.querySelector('.user-arrow-rotator') as HTMLElement | null;
      if (rotator) {
        rotator.style.transform = `rotate(${bearing}deg)`;
      }

      // Turn-by-Turn Maneuver Step Progress & Speech Guidance
      const activeSteps = turnStepsRef.current;
      const activeStepIdx = currentStepIndexRef.current;
      if (isTurnByTurnActiveRef.current && activeSteps.length > 0) {
        const activeStep = activeSteps[activeStepIdx];
        if (activeStep) {
          const stepDistM = Math.round(
            calculateDistanceKm(latitude, longitude, activeStep.lat, activeStep.lng) * 1000
          );
          if (stepDistM <= 40 && activeStepIdx < activeSteps.length - 1) {
            const nextIdx = activeStepIdx + 1;
            setCurrentStepIndex(nextIdx);
            playTurnChime(isVoiceMutedRef.current);
            speakInstruction(activeSteps[nextIdx].instruction, isVoiceMutedRef.current);
          }
        }
      }

      // Arrival Announcement (< 35 meters)
      if (meters <= 35 && !hasAnnouncedArrivalRef.current) {
        hasAnnouncedArrivalRef.current = true;
        playTurnChime(isVoiceMutedRef.current);
        speakInstruction(`অভিনন্দন! আপনি ${currentSelectedShop.name}-এ পৌঁছে গেছেন।`, isVoiceMutedRef.current);
      }

      // Smoothly update live polyline from device's live location to destination
      if (routePolylineRef.current && mapInstanceRef.current) {
        try {
          if (routeCoordinatesRef.current && routeCoordinatesRef.current.length > 1) {
            const upcoming = routeCoordinatesRef.current.slice(Math.max(0, activeStepIdx));
            routePolylineRef.current.setLatLngs([[latitude, longitude], ...upcoming]);
          } else {
            routePolylineRef.current.setLatLngs([
              [latitude, longitude],
              [sLat, sLng],
            ]);
          }
        } catch {}
      }
    }
  };

  // 2-Second Live Navigation & Direction GPS Update Engine (with in-flight guard & visibility pause)
  useEffect(() => {
    if (!isLiveTracking) {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      if (liveIntervalRef.current) {
        clearInterval(liveIntervalRef.current);
        liveIntervalRef.current = null;
      }
      gpsInFlightRef.current = false;
      return;
    }

    const fetchGpsTick = (highAcc = true) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (gpsInFlightRef.current) return;

      gpsInFlightRef.current = true;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          gpsInFlightRef.current = false;
          const spd = pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0;
          applyUserLocationOnMap(pos.coords.latitude, pos.coords.longitude, spd);
        },
        () => {
          // Low accuracy retry on timeout
          navigator.geolocation?.getCurrentPosition(
            (pos2) => {
              gpsInFlightRef.current = false;
              applyUserLocationOnMap(pos2.coords.latitude, pos2.coords.longitude);
            },
            () => {
              gpsInFlightRef.current = false;
            },
            { enableHighAccuracy: false, timeout: 3500, maximumAge: 10000 }
          );
        },
        { enableHighAccuracy: highAcc, timeout: 3500, maximumAge: 1800 }
      );
    };

    // Immediate initial ping
    fetchGpsTick(true);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchGpsTick(true);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Watch position for OS-level movement updates
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        watchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => {
            const spd = pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0;
            applyUserLocationOnMap(pos.coords.latitude, pos.coords.longitude, spd);
          },
          () => {},
          { enableHighAccuracy: true, timeout: 5000, maximumAge: 1800 }
        );
      } catch {
        // ignore
      }
    }

    // 2-Second Interval: guaranteed update every 2000 milliseconds while foregrounded
    liveIntervalRef.current = setInterval(() => {
      fetchGpsTick(true);
    }, 2000);

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      if (liveIntervalRef.current) {
        clearInterval(liveIntervalRef.current);
        liveIntervalRef.current = null;
      }
      gpsInFlightRef.current = false;
    };
  }, [isLiveTracking, selectedShop?.id]);

  // Locate User with multi-stage fallback
  const handleLocateMe = () => {
    setIsLocating(true);
    setLocationError(null);

    const tryIPFallback = async () => {
      try {
        const res = await fetch('https://get.geojs.io/v1/ip/geo.json');
        if (res.ok) {
          const data = await res.json();
          const ipLat = parseFloat(data.latitude);
          const ipLng = parseFloat(data.longitude);
          if (!isNaN(ipLat) && !isNaN(ipLng)) {
            setIsLocating(false);
            applyUserLocationOnMap(ipLat, ipLng);
            return;
          }
        }
      } catch {
        // ignore
      }
      setIsLocating(false);
      setLocationError('লোকেশন পাওয়া যায়নি। অনুগ্রহ করে ডিভাইসের GPS অন করুন।');
    };

    if (!navigator.geolocation) {
      tryIPFallback();
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        applyUserLocationOnMap(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        navigator.geolocation.getCurrentPosition(
          (pos2) => {
            setIsLocating(false);
            applyUserLocationOnMap(pos2.coords.latitude, pos2.coords.longitude);
          },
          () => {
            tryIPFallback();
          },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
        );
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  };

  // High Accuracy Shop GPS Position Updater with fallback
  const handleUpdateShopGPS = (shopId: string) => {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError('আপনার ডিভাইসে জিপিএস সাপোর্ট নেই');
      return;
    }

    const applyShopGPS = (latitude: number, longitude: number) => {
      setIsUpdatingGPS(false);
      const preciseLat = Number(latitude.toFixed(6));
      const preciseLng = Number(longitude.toFixed(6));

      if (onUpdateShopCoordinates) {
        onUpdateShopCoordinates(shopId, preciseLat, preciseLng);
        setSelectedShopId(shopId);
        applyUserLocationOnMap(preciseLat, preciseLng, 0, true);
        if (mapInstanceRef.current) {
          mapInstanceRef.current.setView([preciseLat, preciseLng], 17);
        }
      }
    };

    setIsUpdatingGPS(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyShopGPS(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        navigator.geolocation.getCurrentPosition(
          (pos2) => {
            applyShopGPS(pos2.coords.latitude, pos2.coords.longitude);
          },
          (err) => {
            setIsUpdatingGPS(false);
            let msg = 'জিপিএস লোকেশন রিড করা যায়নি।';
            if (err.code === 1) {
              msg = 'লোকেশন পারমিশন ডিনাই করা হয়েছে। অনুগ্রহ করে ব্রাউজার সেটিংসে জিপিএস অনুমতি দিন।';
            } else if (err.code === 2) {
              msg = 'ফোনের জিপিএস সিগন্যাল পাওয়া যাচ্ছে না।';
            } else if (err.code === 3) {
              msg = 'জিপিএস রিকোয়েস্ট টাইমআউট হয়েছে।';
            }
            setLocationError(msg);
          },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
        );
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  };

  // Automatically focus shop and draw turn-by-turn route if targetShopId is provided
  useEffect(() => {
    if (targetShopId) {
      if (lastNavigatedTargetIdRef.current === targetShopId) return;

      const found = shops.find((s) => s.id === targetShopId);
      if (found) {
        lastNavigatedTargetIdRef.current = targetShopId;
        if (selectedRoute !== 'all' && found.routeArea !== selectedRoute) {
          setSelectedRoute('all');
        }
        setSelectedShopId(found.id);
        setIsBottomCardMinimized(true);
        const [fLat, fLng] = resolveCoordsForShop(found);

        if (mapInstanceRef.current) {
          mapInstanceRef.current.setView([fLat, fLng], 16, { animate: true });
        }

        const currentOrigin = userLocationRef.current;
        if (currentOrigin) {
          const dist = calculateDistanceKm(currentOrigin.lat, currentOrigin.lng, fLat, fLng);
          const text = dist < 1 ? `${Math.round(dist * 1000)} মিটার` : `${dist.toFixed(2)} কিমি`;
          setDirectionDistanceText(text);
          drawDirectionRoute({ ...found, lat: fLat, lng: fLng }, true, currentOrigin);
        } else {
          pendingTargetShopRef.current = { shop: found, activateTurnByTurn: true };
          handleLocateMe();
        }
      }
    } else {
      lastNavigatedTargetIdRef.current = null;
    }
  }, [targetShopId, shops]);

  // Fetch real road route & turn-by-turn steps from free OSRM service or intelligent fallback
  const fetchRoadRouteAndSteps = async (
    startLat: number,
    startLng: number,
    destLat: number,
    destLng: number,
    shopName: string
  ): Promise<{ coordinates: [number, number][]; steps: NavigationTurnStep[] }> => {
    setIsRoutingLoading(true);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('OSRM API status ' + res.status);
      const data = await res.json();
      if (data.routes && data.routes.length > 0) {
        const route = data.routes[0];
        const coordinates: [number, number][] = route.geometry.coordinates.map(
          (c: [number, number]) => [c[1], c[0]]
        );
        const rawSteps = route.legs?.[0]?.steps || [];
        const steps: NavigationTurnStep[] = rawSteps.map((st: any, i: number) => {
          const type = st.maneuver?.type || 'turn';
          const modifier = st.maneuver?.modifier || 'straight';
          const road = st.name || '';
          let instruction = '';

          if (type === 'depart') {
            instruction = road ? `${road}-এ যাত্রা শুরু করুন` : 'যাত্রা শুরু করে সোজা এগোন';
          } else if (type === 'arrive') {
            instruction = `গন্তব্যে পৌঁছে গেছেন (${shopName})`;
          } else if (modifier.includes('left')) {
            instruction = modifier.includes('slight') ? 'হালকা বামে মোড় নিন' : 'বামে মোড় নিন';
            if (road) instruction += ` (${road})`;
          } else if (modifier.includes('right')) {
            instruction = modifier.includes('slight') ? 'হালকা ডানে মোড় নিন' : 'ডানে মোড় নিন';
            if (road) instruction += ` (${road})`;
          } else if (modifier === 'uturn') {
            instruction = 'ইউ-টার্ন নিয়ে ঘুরে যান';
          } else {
            instruction = road ? `${road}-এ সোজা চলুন` : 'সোজা এগিয়ে যান';
          }

          return {
            id: `step-${i}`,
            instruction,
            modifier: type === 'arrive' ? 'arrive' : modifier,
            distanceMeters: Math.round(st.distance || 0),
            roadName: road || 'প্রধান সড়ক',
            lat: st.maneuver?.location?.[1] || startLat,
            lng: st.maneuver?.location?.[0] || startLng,
          };
        });

        return { coordinates, steps };
      }
    } catch (e) {
      console.warn('OSRM routing fallback used:', e);
    } finally {
      setIsRoutingLoading(false);
    }

    // Direct fallback steps if OSRM is slow or offline
    const distM = Math.round(calculateDistanceKm(startLat, startLng, destLat, destLng) * 1000);
    const bearing = calculateBearingDegrees(startLat, startLng, destLat, destLng);
    const dir = getCompassDirectionName(bearing);
    const fallbackSteps: NavigationTurnStep[] = [
      {
        id: 'step-0',
        instruction: `${dir} অভিমুখে যাত্রা শুরু করুন`,
        modifier: 'straight',
        distanceMeters: Math.max(50, Math.round(distM * 0.4)),
        roadName: 'প্রধান সংযোগ সড়ক',
        lat: startLat,
        lng: startLng,
      },
      {
        id: 'step-1',
        instruction: `দোকানের সংযোগ সড়কে অগ্রসর হোন (${dir})`,
        modifier: 'straight',
        distanceMeters: Math.max(50, Math.round(distM * 0.4)),
        roadName: 'বাজার সড়ক',
        lat: Number(((startLat + destLat) / 2).toFixed(6)),
        lng: Number(((startLng + destLng) / 2).toFixed(6)),
      },
      {
        id: 'step-2',
        instruction: `গন্তব্য (${shopName}) সামনেই অবস্থান করছে`,
        modifier: 'arrive',
        distanceMeters: Math.max(20, Math.round(distM * 0.2)),
        roadName: shopName,
        lat: destLat,
        lng: destLng,
      },
    ];

    return {
      coordinates: [
        [startLat, startLng],
        [destLat, destLng],
      ],
      steps: fallbackSteps,
    };
  };

  // Draw visual navigation polyline on map and start Turn-by-Turn GPS navigation
  const drawDirectionRoute = async (
    shop: Shop,
    activateTurnByTurn = true,
    coordsOverride?: { lat: number; lng: number }
  ) => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    setIsLiveTracking(true);
    setAutoFollow(true);
    hasAnnouncedArrivalRef.current = false;

    const [sLat, sLng] = resolveCoordsForShop(shop);

    // Clear previous polyline
    if (routePolylineRef.current) {
      map.removeLayer(routePolylineRef.current);
      routePolylineRef.current = null;
    }

    const origin = coordsOverride || userLocationRef.current;
    if (!origin) {
      pendingTargetShopRef.current = { shop, activateTurnByTurn };
      handleLocateMe();
      return;
    }

    const { coordinates, steps } = await fetchRoadRouteAndSteps(
      origin.lat,
      origin.lng,
      sLat,
      sLng,
      shop.name
    );

    routeCoordinatesRef.current = coordinates;

    if (!mapInstanceRef.current || !mapContainerRef.current) return;
    const currentMap = mapInstanceRef.current;

    try {
      const polyline = L.polyline(coordinates, {
        color: '#059669',
        weight: 6,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      });

      polyline.addTo(currentMap);
      routePolylineRef.current = polyline;

      currentMap.fitBounds(polyline.getBounds(), { padding: [70, 70], maxZoom: 17 });
    } catch {}

    setTurnSteps(steps);
    setCurrentStepIndex(0);

    if (activateTurnByTurn) {
      setIsTurnByTurnActive(true);
      setIsBottomCardMinimized(true);
      playTurnChime(isVoiceMutedRef.current);
      if (steps.length > 0) {
        speakInstruction(`যাত্রা শুরু করুন। ${steps[0].instruction}`, isVoiceMutedRef.current);
      }
      setTimeout(() => {
        map.invalidateSize();
      }, 150);
    }

    const dist = calculateDistanceKm(origin.lat, origin.lng, sLat, sLng);
    const meters = Math.round(dist * 1000);
    setLiveDistanceMeters(meters);
    const text = meters < 1000 ? `${meters} মিটার` : `${dist.toFixed(2)} কিমি`;
    setDirectionDistanceText(text);

    const bearing = calculateBearingDegrees(origin.lat, origin.lng, sLat, sLng);
    liveHeadingRef.current = bearing;
    setLiveHeadingDeg(bearing);
  };

  // Close selected shop drawer and clear polyline
  const handleCloseSelectedShop = () => {
    pendingTargetShopRef.current = null;
    lastNavigatedTargetIdRef.current = null;
    routeCoordinatesRef.current = [];
    liveHeadingRef.current = null;
    setSelectedShopId(null);
    setDirectionDistanceText(null);
    setLiveDistanceMeters(null);
    setLiveHeadingDeg(null);
    setIsTurnByTurnActive(false);
    setIsBottomCardMinimized(false);
    setTurnSteps([]);
    setCurrentStepIndex(0);
    setShowStepsModal(false);
    hasAnnouncedArrivalRef.current = false;
    if (onClearTargetShop) onClearTargetShop();
    if (mapInstanceRef.current && routePolylineRef.current) {
      mapInstanceRef.current.removeLayer(routePolylineRef.current);
      routePolylineRef.current = null;
    }
  };

  // Focus a specific shop on the map
  const handleFocusShop = (shop: Shop) => {
    setSelectedShopId(shop.id);
    setIsBottomCardMinimized(false);
    const [sLat, sLng] = resolveCoordsForShop(shop);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setView([sLat, sLng], 16, { animate: true });
    }
    const origin = userLocationRef.current;
    if (origin) {
      const dist = calculateDistanceKm(origin.lat, origin.lng, sLat, sLng);
      const text = dist < 1 ? `${Math.round(dist * 1000)} মিটার` : `${dist.toFixed(2)} কিমি`;
      setDirectionDistanceText(text);
      drawDirectionRoute({ ...shop, lat: sLat, lng: sLng }, true, origin);
    }
  };

  // Get Safe Google Maps Turn-by-Turn GPS Navigation URL
  const getDirectionsUrl = (shop: Shop) => {
    const [sLat, sLng] = resolveCoordsForShop(shop);
    const originParam = userLocation ? `&origin=${userLocation.lat},${userLocation.lng}` : '';
    return `https://www.google.com/maps/dir/?api=1&destination=${sLat},${sLng}${originParam}&dir_action=navigate`;
  };

  // Due Collection Submit (validates positive amount and guards against overpayment)
  const handleDueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShop) return;
    const maxDue = Math.max(0, Number(selectedShop.previousDue) || 0);
    if (maxDue <= 0) {
      setDueError('এই দোকানের কোনো বকেয়া নেই');
      return;
    }
    const amount = parseBanglaNumber(dueAmount, NaN);
    if (isNaN(amount) || amount <= 0) {
      setDueError('সঠিক টাকার অংক লিখুন');
      return;
    }
    if (amount > maxDue) {
      setDueError(`সর্বোচ্চ বকেয়া ৳${maxDue.toLocaleString()} এর বেশি আদায় করা যাবে না`);
      return;
    }
    setDueError(null);
    onRecordDuePayment(selectedShop.id, amount, dueMethod, dueNotes.trim() || undefined);
    setIsDueModalOpen(false);
    setDueAmount('');
    setDueNotes('');
  };

  return (
    <div className="space-y-3">
      {/* Top Header & Metrics Bar */}
      <div className="bg-white rounded-2xl p-3 sm:p-4 border border-neutral-200/90 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
              <Compass className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-neutral-900 leading-tight">
                ফিল্ড রুট ম্যাপ (Free Interactive Map)
              </h2>
              <p className="text-xs text-neutral-500">
                ওপেন-স্ট্রিট ম্যাপ দিয়ে দোকানের অবস্থান, বকেয়া ট্র্যাকিং ও দ্রুত নেভিগেশন
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Live GPS Locate button */}
          <button
            onClick={handleLocateMe}
            disabled={isLocating}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold shadow-xs transition-all disabled:opacity-50"
          >
            <LocateFixed className={`w-4 h-4 ${isLocating ? 'animate-spin' : ''}`} />
            <span>{isLocating ? 'লোকেশন ট্র্যাকিং...' : 'আমার অবস্থান (GPS)'}</span>
          </button>

          {/* Quick Stats */}
          <div className="flex items-center gap-1.5 text-xs font-semibold bg-neutral-100 px-2.5 py-1.5 rounded-xl border border-neutral-200">
            <span className="text-neutral-600">দোকান: {filteredShops.length}টি</span>
            <span className="text-neutral-300">|</span>
            <span className="text-rose-600">
              বকেয়া: ৳
              {filteredShops
                .reduce((sum, s) => sum + (Number(s.previousDue) || 0), 0)
                .toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {locationError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{locationError}</span>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bg-white rounded-2xl p-2.5 sm:p-3 border border-neutral-200/90 shadow-xs flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-neutral-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ম্যাপে দোকান বা ফোন খুঁজুন..."
            className="w-full text-xs pl-8 pr-3 py-1.5 rounded-xl border border-neutral-300 text-neutral-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        {/* Route Selector */}
        <select
          value={selectedRoute}
          onChange={(e) => setSelectedRoute(e.target.value)}
          className="text-xs bg-neutral-100 border border-neutral-300 rounded-xl px-2.5 py-1.5 text-neutral-800 font-medium focus:outline-hidden"
        >
          <option value="all">সকল রুট ({shops.length})</option>
          {routes.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        {/* Due filter chips */}
        <div className="flex items-center gap-1 text-xs">
          <button
            onClick={() => setDueFilter('ALL')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
              dueFilter === 'ALL'
                ? 'bg-neutral-800 text-white'
                : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
            }`}
          >
            সব ({dueFilterCounts.all})
          </button>
          <button
            onClick={() => setDueFilter('DUE')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
              dueFilter === 'DUE'
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            বকেয়া দোকান ({dueFilterCounts.due})
          </button>
          <button
            onClick={() => setDueFilter('PAID')}
            className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
              dueFilter === 'PAID'
                ? 'bg-emerald-600 text-white'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            পরিশোধিত ({dueFilterCounts.paid})
          </button>
        </div>
      </div>

      {/* Main Map & Side List Container */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Map Canvas */}
        <div
          className={`transition-all duration-300 ${
            isFullScreenMap
              ? 'fixed inset-0 z-50 w-screen h-screen rounded-none border-0'
              : `lg:col-span-8 xl:col-span-9 relative bg-neutral-200 rounded-3xl overflow-hidden border border-neutral-300 shadow-sm ${
                  isTurnByTurnActive ? 'h-[580px] sm:h-[660px]' : 'h-[460px] sm:h-[520px]'
                }`
          }`}
        >
          <div ref={mapContainerRef} className="w-full h-full z-0" />

          {/* Map Layer Switcher & Legend */}
          <div
            className={`absolute z-10 flex flex-col items-end gap-1.5 pointer-events-auto transition-all duration-200 ${
              isTurnByTurnActive
                ? 'top-[96px] sm:top-3 right-2 sm:right-3'
                : 'top-3 right-3'
            }`}
          >
            {/* Map Layer Switcher: MapTiler Outdoor v4, Satellite, Street Map */}
            <div className="bg-white/95 backdrop-blur-xs p-1 rounded-xl border border-neutral-200 shadow-md flex items-center gap-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setMapLayerType('outdoor')}
                className={`px-2 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                  mapLayerType === 'outdoor'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-neutral-700 hover:bg-neutral-100'
                }`}
                title="ম্যাপটাইলার আউটডোর v4 ম্যাপ (টাইল ক্যাশিং সহ)"
              >
                <span>🌲 আউটডোর v4</span>
              </button>
              <button
                type="button"
                onClick={() => setMapLayerType('satellite')}
                className={`px-2 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                  mapLayerType === 'satellite'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-neutral-700 hover:bg-neutral-100'
                }`}
                title="ফুড ডেলিভারি অ্যাপসের মতো স্পষ্ট স্যাটেলাইট ঘর-বাড়ি ও ছাদ ভিউ (ফ্রি)"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                <span>🛰️ স্যাটেলাইট</span>
              </button>
              <button
                type="button"
                onClick={() => setMapLayerType('streets')}
                className={`px-2 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                  mapLayerType === 'streets'
                    ? 'bg-neutral-900 text-white shadow-xs'
                    : 'text-neutral-700 hover:bg-neutral-100'
                }`}
                title="ফ্রি সাধারণ রোড ম্যাপ ভিউ"
              >
                <Layers className="w-3 h-3" />
                <span>রোড ম্যাপ</span>
              </button>
            </div>

            {/* Tile Caching Status Widget */}
            <div className="bg-emerald-950/90 text-white backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-emerald-500/40 shadow-xs flex items-center justify-between gap-2 text-[10px] font-bold">
              <div className="flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-emerald-300">টাইল ক্যাশিং:</span>
                <span className="text-white font-extrabold">সক্রিয় (API সাশ্রয়ী)</span>
                {cachedTileCount > 0 && (
                  <span className="bg-emerald-800 text-emerald-200 px-1.5 py-0.5 rounded-full text-[9px] font-mono">
                    {cachedTileCount}টি সংরক্ষিত
                  </span>
                )}
              </div>
              {cachedTileCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearTileCache();
                    setCachedTileCount(0);
                  }}
                  className="text-emerald-400 hover:text-rose-300 p-0.5 rounded cursor-pointer transition-colors"
                  title="ক্যাশ পরিষ্কার করুন"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Map Legend & Fullscreen Toggle */}
            <div className="flex items-center gap-1.5">
              <div className="bg-white/95 backdrop-blur-xs px-2.5 py-1.5 rounded-xl border border-neutral-200 shadow-xs text-[11px] font-bold flex items-center gap-2.5">
                <span className="flex items-center gap-1 text-rose-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                  বকেয়া
                </span>
                <span className="flex items-center gap-1 text-emerald-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                  পরিশোধিত
                </span>
                <span className="text-neutral-500 text-[10px]" title="যেসব দোকানে GPS সেট করা হয়নি সেগুলোতে ~ চিহ্ন থাকে">
                  ~ আনুমানিক
                </span>
                {userLocation && (
                  <span className="flex items-center gap-1 text-blue-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse" />
                    আমি
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsFullScreenMap((prev) => !prev)}
                className="bg-white/95 hover:bg-neutral-100 text-neutral-800 p-2 rounded-xl border border-neutral-200 shadow-xs cursor-pointer transition-colors"
                title={isFullScreenMap ? 'ফুলস্ক্রিন বন্ধ করুন' : 'ম্যাপ বড় করে দেখুন (ফুলস্ক্রিন)'}
              >
                {isFullScreenMap ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Turn-by-Turn Driver Navigation HUD (Top-Left when active) */}
          {selectedShop && isTurnByTurnActive && (
            <div className="absolute top-3 left-3 z-20 max-w-[285px] sm:max-w-sm animate-in fade-in slide-in-from-top duration-200">
              <div className="bg-neutral-900/95 backdrop-blur-md text-white rounded-2xl border border-emerald-500/50 shadow-2xl overflow-hidden">
                <div className="p-2.5 sm:p-3 bg-gradient-to-r from-emerald-800 to-teal-800 flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                    {renderManeuverIcon(turnSteps[currentStepIndex]?.modifier || 'straight', 'w-6 h-6 text-white')}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-black text-white leading-snug">
                      {isRoutingLoading
                        ? 'সড়ক রুট নির্ণয় হচ্ছে...'
                        : turnSteps[currentStepIndex]?.instruction || `${selectedShop.name}-এর দিকে এগোন`}
                    </div>
                    <div className="text-[10px] text-emerald-200 font-semibold flex items-center gap-1.5 mt-0.5 truncate">
                      <span>
                        {turnSteps[currentStepIndex]?.distanceMeters
                          ? `পরবর্তী ধাপ: ${turnSteps[currentStepIndex].distanceMeters} মি.`
                          : 'লাইভ নির্দেশনা'}
                      </span>
                      {turnSteps[currentStepIndex]?.roadName && (
                        <>
                          <span>•</span>
                          <span className="truncate">{turnSteps[currentStepIndex].roadName}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-2.5 py-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-bold bg-neutral-950/90">
                  <div className="flex items-center gap-1.5 text-emerald-400 font-mono">
                    <span>
                      মোট: {liveDistanceMeters !== null
                        ? liveDistanceMeters < 1000
                          ? `${liveDistanceMeters} মি.`
                          : `${(liveDistanceMeters / 1000).toFixed(2)} কিমি`
                        : directionDistanceText || '...'}
                    </span>
                    {liveSpeedKmh > 2 && (
                      <span className="text-neutral-400">• {liveSpeedKmh} km/h</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setIsVoiceMuted((prev) => !prev)}
                      className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-colors ${
                        !isVoiceMuted
                          ? 'bg-emerald-700 text-white'
                          : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                      }`}
                      title={isVoiceMuted ? 'আওয়াজ চালু করুন' : 'আওয়াজ বন্ধ করুন'}
                    >
                      {isVoiceMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                      <span>{isVoiceMuted ? 'মিউট' : 'আওয়াজ'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const next = !autoFollow;
                        setAutoFollow(next);
                        if (next && mapInstanceRef.current && userLocation) {
                          mapInstanceRef.current.setView([userLocation.lat, userLocation.lng], 16, { animate: true });
                        }
                      }}
                      className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-colors ${
                        autoFollow
                          ? 'bg-emerald-600 text-white'
                          : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                      }`}
                      title="ক্যামেরা অটো-ফলো চালু/বন্ধ"
                    >
                      <Target className="w-3 h-3" />
                      <span>{autoFollow ? 'অটো-লক' : 'লক'}</span>
                    </button>

                    {turnSteps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowStepsModal(true)}
                        className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 cursor-pointer transition-colors"
                        title="সবগুলো মোড় ও নির্দেশনা তালিকা দেখুন"
                      >
                        <List className="w-3 h-3" />
                        <span>ধাপসমূহ ({turnSteps.length})</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}



          {/* Standard Compass Top Banner if Turn-by-Turn is NOT active */}
          {selectedShop && userLocation && !isTurnByTurnActive && (
            <div className="absolute top-3 left-3 z-10 flex flex-col gap-1.5 max-w-[270px] sm:max-w-xs animate-in fade-in slide-in-from-top duration-200">
              <div className="bg-neutral-900/95 backdrop-blur-md text-white p-2.5 rounded-2xl border border-neutral-700/80 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className="w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center justify-center shrink-0 transition-transform duration-500"
                      style={{
                        transform: `rotate(${liveHeadingDeg || 0}deg)`,
                      }}
                      title="দোকানের দিকে কম্পাস অভিমুখ"
                    >
                      <NavIcon className="w-4 h-4 fill-emerald-400 text-emerald-400" />
                    </div>
                    <div>
                      <div className="text-[11px] font-black text-white flex items-center gap-1 leading-tight">
                        <span>
                          {liveDistanceMeters !== null && liveDistanceMeters <= 35
                            ? 'দোকানের সামনে আছেন'
                            : liveHeadingDeg !== null
                            ? getCompassDirectionName(liveHeadingDeg)
                            : 'অগ্রসর হোন'}
                        </span>
                      </div>
                      <div className="text-[10px] text-emerald-400 font-bold font-mono">
                        {liveDistanceMeters !== null
                          ? liveDistanceMeters < 1000
                            ? `${liveDistanceMeters} মিটার বাকি`
                            : `${(liveDistanceMeters / 1000).toFixed(2)} কিমি বাকি`
                          : ''}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setAutoFollow(true);
                      if (mapInstanceRef.current && userLocation) {
                        mapInstanceRef.current.setView([userLocation.lat, userLocation.lng], 16, { animate: true });
                      }
                    }}
                    className={`px-2 py-1 rounded-xl text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition-all active:scale-95 ${
                      autoFollow
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs'
                        : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-600'
                    }`}
                    title={autoFollow ? 'অটো-ফলো মোড চালু: চলার সাথে সাথে ক্যামেরা সেন্টারে থাকবে' : 'ক্যামেরা কেন্দ্রে লক করতে ক্লিক করুন'}
                  >
                    <Target className={`w-3 h-3 ${autoFollow ? 'text-white' : 'text-neutral-400'}`} />
                    <span>{autoFollow ? 'অটো-লক' : 'লক করুন'}</span>
                  </button>
                </div>

                <div className="text-[10px] text-neutral-300 mt-1 pt-1 border-t border-neutral-800 flex items-center justify-between">
                  <span className="truncate">গন্তব্য: <b className="text-white">{selectedShop.name}</b></span>
                  <span className="text-[9px] text-emerald-400 font-mono shrink-0">২ সে. লাইভ</span>
                </div>
              </div>
            </div>
          )}

          {/* Minimal Floating Navigation Controls (Clean, Unobtrusive, No screen obstruction) */}
          {selectedShop && isTurnByTurnActive && isBottomCardMinimized && (
            <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5 animate-in fade-in duration-150">
              <button
                type="button"
                onClick={handleCloseSelectedShop}
                className="px-2.5 py-1.5 bg-neutral-900/90 hover:bg-rose-900 text-white rounded-xl text-xs font-bold shadow-md border border-neutral-700/80 flex items-center gap-1 cursor-pointer transition-colors backdrop-blur-xs active:scale-95"
                title="নেভিগেশন বন্ধ করুন"
              >
                <X className="w-3.5 h-3.5 text-rose-400" />
                <span>নেভিগেশন বন্ধ</span>
              </button>
              <button
                type="button"
                onClick={() => setIsBottomCardMinimized(false)}
                className="px-2.5 py-1.5 bg-white/95 hover:bg-neutral-100 text-neutral-800 rounded-xl text-xs font-bold shadow-md border border-neutral-300 flex items-center gap-1 cursor-pointer transition-colors backdrop-blur-xs active:scale-95"
                title="দোকানের বিস্তারিত তথ্য দেখুন"
              >
                <Store className="w-3.5 h-3.5 text-emerald-600" />
                <span className="truncate max-w-[130px]">{selectedShop.name}</span>
              </button>
            </div>
          )}

          {/* 2. FULL SHOP ACTION CARD when NOT minimized (or when navigation hasn't started yet) */}
          {selectedShop && (!isTurnByTurnActive || !isBottomCardMinimized) && (
            <div className="absolute bottom-2.5 left-2 right-2 sm:left-4 sm:right-4 z-20 bg-white/98 backdrop-blur-md rounded-2xl p-3 sm:p-3.5 border border-neutral-200 shadow-2xl max-w-xl mx-auto animate-in fade-in slide-in-from-bottom duration-200 max-h-[75vh] overflow-y-auto">
              {/* Live 2-Second Navigation Tracker Banner */}
              <div className="mb-2.5 p-2.5 rounded-xl bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 border border-emerald-200/90 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-3 w-3">
                      {isLiveTracking && (
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      )}
                      <span className={`relative inline-flex rounded-full h-3 w-3 ${isLiveTracking ? 'bg-emerald-600' : 'bg-neutral-400'}`}></span>
                    </span>
                    <span className="text-[11px] font-black text-emerald-950 flex items-center gap-1">
                      <Radio className="w-3.5 h-3.5 text-emerald-700 animate-pulse" />
                      {isLiveTracking ? 'লাইভ ডিরেকশন সক্রিয় (প্রতি ২ সেকেন্ডে আপডেট হচ্ছে)' : 'লাইভ ট্র্যাকিং স্থগিত'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsLiveTracking((prev) => !prev)}
                    className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold border bg-white hover:bg-neutral-50 text-neutral-800 border-neutral-300 flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95 transition-all"
                    title={isLiveTracking ? '২ সেকেন্ড পর পর লাইভ ট্র্যাকিং বন্ধ করুন' : '২ সেকেন্ড পর পর লাইভ ট্র্যাকিং চালু করুন'}
                  >
                    {isLiveTracking ? (
                      <>
                        <Pause className="w-3 h-3 text-neutral-600" />
                        <span>পজ</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 text-emerald-600" />
                        <span>২ সে. ট্র্যাকিং চালু</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Distance & Real-Time Direction Details */}
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center">
                  <div className="bg-white/90 p-1.5 rounded-lg border border-emerald-200/60 shadow-2xs">
                    <span className="text-[9px] text-neutral-500 font-bold block">দোকানের দূরত্ব</span>
                    <span className="text-xs sm:text-sm font-black font-mono text-emerald-700">
                      {liveDistanceMeters !== null
                        ? liveDistanceMeters < 1000
                          ? `${liveDistanceMeters} মিটার`
                          : `${(liveDistanceMeters / 1000).toFixed(2)} কিমি`
                        : directionDistanceText || 'নির্ণয় হচ্ছে...'}
                    </span>
                  </div>

                  <div className="bg-white/90 p-1.5 rounded-lg border border-emerald-200/60 shadow-2xs">
                    <span className="text-[9px] text-neutral-500 font-bold block flex items-center justify-center gap-0.5">
                      <Bike className="w-2.5 h-2.5 text-blue-600" />
                      বাইকে আনুমানিক
                    </span>
                    <span className="text-xs font-black text-blue-700">
                      ~ {liveDistanceMeters !== null ? Math.max(1, Math.ceil((liveDistanceMeters / 1000 / 22) * 60)) : 1} মিনিট
                    </span>
                  </div>

                  <div className="bg-white/90 p-1.5 rounded-lg border border-emerald-200/60 shadow-2xs">
                    <span className="text-[9px] text-neutral-500 font-bold block flex items-center justify-center gap-0.5">
                      <Footprints className="w-2.5 h-2.5 text-amber-600" />
                      হেঁটে আনুমানিক
                    </span>
                    <span className="text-xs font-black text-amber-700">
                      ~ {liveDistanceMeters !== null ? Math.max(1, Math.ceil((liveDistanceMeters / 1000 / 4.5) * 60)) : 3} মিনিট
                    </span>
                  </div>

                  <div className="bg-white/90 p-1.5 rounded-lg border border-emerald-200/60 shadow-2xs">
                    <span className="text-[9px] text-neutral-500 font-bold block flex items-center justify-center gap-0.5">
                      <Compass className="w-2.5 h-2.5 text-purple-600" />
                      অভিমুখ (দিক)
                    </span>
                    <span className="text-[11px] font-black text-purple-800 truncate block">
                      {liveHeadingDeg !== null ? getCompassDirectionName(liveHeadingDeg) : 'সোজা'}
                    </span>
                  </div>
                </div>

                {liveDistanceMeters !== null && liveDistanceMeters <= 35 && (
                  <div className="mt-1.5 px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 animate-pulse">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>🎉 আপনি দোকানে পৌঁছেছেন! বকেয়া আদায় বা অর্ডার সংগ্রহ করুন।</span>
                  </div>
                )}
              </div>

              {/* Shop Header & Info */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-extrabold text-sm sm:text-base text-neutral-900">
                      {selectedShop.name}
                    </h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        (Number(selectedShop.previousDue) || 0) > 0
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {(Number(selectedShop.previousDue) || 0) > 0
                        ? `বকেয়া: ৳${(Number(selectedShop.previousDue) || 0).toLocaleString()}`
                        : 'পরিশোধিত'}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    মালিক: {selectedShop.ownerName} | {selectedShop.routeArea}
                  </p>
                  <p className="text-xs text-neutral-600 mt-0.5 flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 text-neutral-400 shrink-0" />
                    {selectedShop.address}
                  </p>
                </div>

                {/* Card Header Actions: Minimize to see map vs Close */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {isTurnByTurnActive && (
                    <button
                      type="button"
                      onClick={() => setIsBottomCardMinimized(true)}
                      className="px-2.5 py-1 rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-black flex items-center gap-1 cursor-pointer transition-all shadow-2xs"
                      title="ম্যাপ দেখার জন্য কার্ড লুকান (ডিরেকশন চালু থাকবে)"
                    >
                      <Eye className="w-3.5 h-3.5 text-emerald-700" />
                      <span>ম্যাপ দেখুন</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (isTurnByTurnActive) {
                        // Crucial fix: Clicking cross while navigating minimizes card so direction stays on the map!
                        setIsBottomCardMinimized(true);
                      } else {
                        handleCloseSelectedShop();
                      }
                    }}
                    className="w-7 h-7 rounded-full bg-neutral-100 text-neutral-600 hover:bg-neutral-200 flex items-center justify-center text-xs font-bold cursor-pointer transition-colors"
                    title={isTurnByTurnActive ? 'ম্যাপ বড় করে দেখুন (মিনিমাইজ)' : 'বন্ধ করুন'}
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-2.5 border-t border-neutral-100">
                {/* 0. Primary Turn-by-Turn Live Navigation Button */}
                <button
                  type="button"
                  onClick={() => {
                    if (isTurnByTurnActive) {
                      setIsBottomCardMinimized(true); // Minimize card to immediately reveal map & direction!
                    } else {
                      drawDirectionRoute(selectedShop, true);
                      setIsBottomCardMinimized(true); // Auto-minimize upon starting navigation!
                    }
                  }}
                  className={`col-span-2 sm:col-span-4 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer active:scale-95 ${
                    isTurnByTurnActive
                      ? 'bg-neutral-900 text-emerald-400 border border-emerald-500'
                      : 'bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 text-white shadow-emerald-900/20'
                  }`}
                >
                  <NavIcon className={`w-4 h-4 ${isTurnByTurnActive ? 'text-emerald-400 animate-spin' : 'text-white'}`} />
                  <span>
                    {isTurnByTurnActive
                      ? '🗺️ ম্যাপ স্ক্রিনে টার্ন-বাই-টার্ন নেভিগেশন দেখুন (মিনিমাইজ)'
                      : '🧭 টার্ন-বাই-টার্ন লাইভ জিপিএস নেভিগেশন শুরু করুন'}
                  </span>
                  {turnSteps.length > 0 && !isTurnByTurnActive && (
                    <span className="text-[10px] bg-white/20 px-1.5 py-0.5 rounded-full font-mono">
                      {turnSteps.length}টি মোড়
                    </span>
                  )}
                </button>

                {/* Explicit End Navigation Button when turn-by-turn is active */}
                {isTurnByTurnActive && (
                  <button
                    type="button"
                    onClick={handleCloseSelectedShop}
                    className="col-span-2 sm:col-span-4 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 transition-colors cursor-pointer active:scale-95"
                    title="টার্ন-বাই-টার্ন নেভিগেশন পুরোপুরি শেষ করুন"
                  >
                    <X className="w-3.5 h-3.5 text-rose-600" />
                    <span>🛑 টার্ন-বাই-টার্ন নেভিগেশন সমাপ্ত করুন</span>
                  </button>
                )}

                {/* 1. Book Order */}
                <button
                  onClick={() => onSelectShopForOrder(selectedShop.id)}
                  className="flex items-center justify-center gap-1 py-2 px-1 bg-emerald-700 hover:bg-emerald-600 text-white font-bold rounded-xl text-[11px] shadow-xs transition-colors cursor-pointer active:scale-95"
                >
                  <Store className="w-3.5 h-3.5 shrink-0" />
                  <span>অর্ডার</span>
                </button>

                {/* 2. Collect Due */}
                <button
                  onClick={() => setIsDueModalOpen(true)}
                  className="flex items-center justify-center gap-1 py-2 px-1 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold rounded-xl text-[11px] shadow-xs transition-colors cursor-pointer active:scale-95"
                >
                  <DollarSign className="w-3.5 h-3.5 shrink-0" />
                  <span>বকেয়া আদায়</span>
                </button>

                {/* 3. Google Maps Directions */}
                <button
                  type="button"
                  onClick={() => {
                    drawDirectionRoute(selectedShop);
                    openExternalLinkSafe(getDirectionsUrl(selectedShop));
                  }}
                  className="flex items-center justify-center gap-1 py-2 px-1 bg-neutral-900 hover:bg-neutral-800 text-white font-bold rounded-xl text-[11px] shadow-xs transition-colors cursor-pointer active:scale-95"
                  title="গুগল ম্যাপে লাইভ টার্ন-বাই-টার্ন নেভিগেশন খুলুন"
                >
                  <NavIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>গুগল নেভিগেশন</span>
                </button>

                {/* 4. Update Current GPS Location */}
                {onUpdateShopCoordinates && (
                  <button
                    onClick={() => handleUpdateShopGPS(selectedShop.id)}
                    disabled={isUpdatingGPS}
                    className="flex items-center justify-center gap-1 py-2 px-1 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-[11px] shadow-xs transition-colors disabled:opacity-50 cursor-pointer active:scale-95"
                    title="দোকানের সামনে দাঁড়িয়ে লাইভ জিপিএস লোকেশন আপডেট করুন"
                  >
                    <LocateFixed className={`w-3.5 h-3.5 text-blue-200 shrink-0 ${isUpdatingGPS ? 'animate-spin' : ''}`} />
                    <span>{isUpdatingGPS ? 'সেট হচ্ছে...' : 'জিপিএস পিন'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Route Shops List & Nearest Shops */}
        <div className="lg:col-span-4 xl:col-span-3 space-y-2.5">
          <div className="bg-white rounded-2xl p-3 border border-neutral-200/90 shadow-xs">
            <h4 className="text-xs font-bold text-neutral-800 uppercase tracking-wider mb-2 flex items-center justify-between">
              <span>{userLocation ? 'নিকটবর্তী দোকানসমূহ (দূরত্ব অনুযায়ী)' : 'রুটের দোকান তালিকা'}</span>
              <span className="text-neutral-400 font-normal">({filteredShops.length})</span>
            </h4>

            <div className="space-y-2 max-h-[440px] overflow-y-auto pr-1">
              {(userLocation ? nearestShops : filteredShops).map((shop) => {
                const isSelected = selectedShop?.id === shop.id;
                const shopDue = Number(shop.previousDue) || 0;
                const isApprox = Boolean((shop as any).isApproxCoords);
                const distanceText =
                  'distanceKm' in shop
                    ? (shop as any).distanceKm < 1
                      ? `${Math.round((shop as any).distanceKm * 1000)} মি.`
                      : `${(shop as any).distanceKm.toFixed(1)} কি.মি.`
                    : null;

                return (
                  <div
                    key={shop.id}
                    onClick={() => handleFocusShop(shop)}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/70 shadow-xs'
                        : 'border-neutral-200 hover:border-neutral-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        <h5 className="font-bold text-xs text-neutral-900 truncate">
                          {shop.name}
                        </h5>
                        <p className="text-[11px] text-neutral-500 truncate">{shop.routeArea || 'রুট নেই'}</p>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                            shopDue > 0
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {shopDue > 0 ? `৳${shopDue.toLocaleString()}` : 'পরিশোধিত'}
                        </span>
                        {distanceText && (
                          <p className="text-[10px] text-blue-600 font-bold mt-0.5">
                            {isApprox ? `~${distanceText} (আনুমানিক)` : distanceText}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 pt-1.5 border-t border-neutral-100 flex items-center justify-between text-[11px]">
                      {shop.phone ? (
                        <a
                          href={`tel:${shop.phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-neutral-600 hover:text-emerald-700 flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3 text-neutral-400" />
                          <span>{shop.phone}</span>
                        </a>
                      ) : (
                        <span className="text-neutral-400 flex items-center gap-1">
                          <Phone className="w-3 h-3 text-neutral-300" />
                          <span>নম্বর নেই</span>
                        </span>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            drawDirectionRoute(shop);
                            openExternalLinkSafe(getDirectionsUrl(shop));
                          }}
                          className="font-bold text-blue-600 hover:text-blue-800 flex items-center gap-0.5 cursor-pointer"
                          title="গুগল ম্যাপে দিকনির্দেশনা দেখুন"
                        >
                          <NavIcon className="w-2.5 h-2.5" />
                          <span>ডিরেকশন</span>
                        </button>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectShopForOrder(shop.id);
                          }}
                          className="font-bold text-emerald-700 hover:text-emerald-900 flex items-center gap-0.5"
                        >
                          <span>অর্ডার</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Due Collection Quick Modal */}
      {isDueModalOpen && selectedShop && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 max-w-sm w-full shadow-2xl border border-neutral-200 animate-in fade-in zoom-in-95 duration-150">
            <h3 className="font-extrabold text-base text-neutral-900 flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-amber-600" />
              বকেয়া টাকা আদায়
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              দোকান: <span className="font-bold text-neutral-800">{selectedShop.name}</span>
            </p>
            <p className="text-xs text-rose-600 font-bold mt-0.5">
              বর্তমান মোট বকেয়া: ৳{(Number(selectedShop.previousDue) || 0).toLocaleString()}
            </p>

            <form onSubmit={handleDueSubmit} className="mt-4 space-y-3">
              {dueError && (
                <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  {dueError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  আদায়কৃত টাকার পরিমাণ (৳)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={dueAmount}
                  onChange={(e) => {
                    setDueAmount(e.target.value);
                    if (dueError) setDueError(null);
                  }}
                  placeholder="যেমন: ২০০০"
                  className="w-full text-base font-black px-3 py-2 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  পেমেন্ট মেথড
                </label>
                <select
                  value={dueMethod}
                  onChange={(e) => setDueMethod(e.target.value as PaymentMethod)}
                  className="w-full text-xs font-semibold px-3 py-2 border border-neutral-300 rounded-xl bg-neutral-50"
                >
                  <option value="CASH">নগদ ক্যাশ (CASH)</option>
                  <option value="BKASH">বিকাশ (bKash)</option>
                  <option value="NAGAD">নগদ (Nagad)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  মন্তব্য / নোট (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={dueNotes}
                  onChange={(e) => setDueNotes(e.target.value)}
                  placeholder="যেমন: দোকানে উপস্থিত থেকে নেওয়া হয়েছে"
                  className="w-full text-xs px-3 py-2 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsDueModalOpen(false);
                    setDueError(null);
                    setDueNotes('');
                  }}
                  className="flex-1 py-2 rounded-xl text-xs font-bold text-neutral-600 bg-neutral-100 hover:bg-neutral-200"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl text-xs font-bold text-neutral-950 bg-amber-500 hover:bg-amber-400 shadow"
                >
                  নিশ্চিত করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Turn-by-Turn Route Steps List Modal */}
      {showStepsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-neutral-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-4 bg-neutral-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <List className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm leading-tight">টার্ন-বাই-টার্ন রুট নির্দেশিকা</h3>
                  <p className="text-[11px] text-neutral-400">
                    গন্তব্য: {selectedShop?.name || 'দোকান'} ({turnSteps.length}টি মোড়)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStepsModal(false)}
                className="w-7 h-7 rounded-full bg-neutral-800 hover:bg-neutral-700 flex items-center justify-center text-xs font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-3 overflow-y-auto space-y-2 flex-1 divide-y divide-neutral-100">
              {turnSteps.map((step, idx) => {
                const isCurrent = idx === currentStepIndex;
                const isPassed = idx < currentStepIndex;
                return (
                  <div
                    key={step.id}
                    className={`pt-2 first:pt-0 p-2 rounded-2xl flex items-center gap-3 transition-colors ${
                      isCurrent
                        ? 'bg-emerald-50/90 border border-emerald-400 shadow-2xs'
                        : isPassed
                        ? 'opacity-50'
                        : 'hover:bg-neutral-50'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isCurrent
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : isPassed
                          ? 'bg-neutral-200 text-neutral-500'
                          : 'bg-neutral-800 text-neutral-200'
                      }`}
                    >
                      {renderManeuverIcon(step.modifier, 'w-5 h-5')}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-extrabold text-neutral-900 leading-snug">
                        {step.instruction}
                      </div>
                      <div className="text-[11px] text-neutral-500 flex items-center gap-2 mt-0.5">
                        <span className="font-mono font-bold text-emerald-700">
                          {step.distanceMeters > 0 ? `${step.distanceMeters} মিটার` : 'গন্তব্য'}
                        </span>
                        <span>•</span>
                        <span className="truncate">{step.roadName}</span>
                      </div>
                    </div>

                    {isCurrent && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-600 text-white shrink-0 shadow-2xs">
                        বর্তমান
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-3 bg-neutral-50 border-t border-neutral-200 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setShowStepsModal(false)}
                className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
