import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getTileConfig, wgs84ToGcj02, type BasemapStyle } from '@/lib/chinaProj';
import { useUiStore } from '@/stores/useUiStore';

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lon: number;
  label?: string;
  sublabel?: string;
  kind?: 'car' | 'destination' | 'charger' | 'place';
  selected?: boolean;
}

export interface RouteMapCanvasProps {
  region: 'CN' | 'INTL' | string;
  carPosition?: { lat: number | null; lon: number | null } | null;
  trackSegments?: Array<Array<[number, number]>> | null;
  markers?: MapMarkerPoint[];
  highlightPoint?: [number, number] | null;
  trackColor?: string;
  trackOpacity?: number;
  trackWeight?: number;
  onSelectMarker?: (marker: MapMarkerPoint) => void;
  heightClassName?: string;
  zoom?: number;
}

function projectPoint(lat: number, lon: number, isChina: boolean): [number, number] {
  return isChina ? wgs84ToGcj02(lat, lon) : [lat, lon];
}

function carIcon(): L.DivIcon {
  return L.divIcon({
    className: 'lp-car-marker',
    html: `<div style="width:18px;height:18px;border-radius:9999px;background:#2563EB;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(37,99,235,0.55);"></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

function pinIcon(kind: 'destination' | 'charger' | 'place', selected?: boolean): L.DivIcon {
  // Ledger palette only: EV blue for charging, ink for destination,
  // neutral grey for places. (Fuel orange / EV blue are energy-only
  // semantics; the old 2.0 teal is retired.)
  const bg =
    kind === 'destination'
      ? '#111827'
      : kind === 'place'
        ? '#6B7280'
        : selected
          ? '#1E40AF'
          : '#2563EB';
  const size = selected ? 18 : kind === 'place' ? 12 : 14;
  return L.divIcon({
    className: 'lp-poi-marker',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function cursorIcon(): L.DivIcon {
  return L.divIcon({
    className: 'lp-cursor-marker',
    html: `<div style="width:16px;height:16px;border-radius:9999px;background:#F59E0B;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(245,158,11,0.35);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

export function RouteMapCanvas({
  region,
  carPosition,
  trackSegments,
  markers = [],
  highlightPoint = null,
  trackColor = '#2563EB',
  trackOpacity = 0.85,
  trackWeight = 3.5,
  onSelectMarker,
  heightClassName = 'h-[260px]',
  zoom = 15,
}: RouteMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const cursorLayerRef = useRef<L.LayerGroup | null>(null);

  const themeMode = useUiStore((s) => s.themeMode);
  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const isChina = region === 'CN';
  const [intlOverride, setIntlOverride] = useState<'carto' | 'osm'>('carto');

  const basemapStyle: BasemapStyle = isChina
    ? 'amap'
    : intlOverride === 'osm'
      ? 'osm'
      : isDark
        ? 'dark_matter'
        : 'positron';

  // Initialize map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      preferCanvas: true,
      zoomControl: true,
      attributionControl: true,
    }).setView([31.2304, 121.4737], zoom);

    const group = L.layerGroup().addTo(map);
    const cursorGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    overlayRef.current = group;
    cursorLayerRef.current = cursorGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      overlayRef.current = null;
      cursorLayerRef.current = null;
    };
  }, [zoom]);

  // Update tile layer when region/theme/basemap changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    const cfg = getTileConfig(basemapStyle);
    tileRef.current = L.tileLayer(cfg.url, {
      subdomains: cfg.subdomains,
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
  }, [basemapStyle]);

  // Update overlays (car marker, track, POIs)
  useEffect(() => {
    const map = mapRef.current;
    const group = overlayRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const bounds: L.LatLngExpression[] = [];

    if (trackSegments && trackSegments.length > 0) {
      for (const seg of trackSegments) {
        if (!seg.length) continue;
        // Drop non-finite coordinates: a single bad point makes Leaflet
        // throw "Invalid LatLng object" and white-screens the page.
        const pts = seg
          .filter(
            ([la, lo]) =>
              typeof la === 'number' &&
              typeof lo === 'number' &&
              Number.isFinite(la) &&
              Number.isFinite(lo),
          )
          .map(([la, lo]) => projectPoint(la, lo, isChina));
        if (pts.length >= 2) {
          L.polyline(pts, {
            color: trackColor,
            weight: trackWeight,
            opacity: trackOpacity,
          }).addTo(group);
        }
        for (const p of pts) bounds.push(p);
      }
    }

    if (
      carPosition &&
      carPosition.lat != null &&
      carPosition.lon != null &&
      Number.isFinite(carPosition.lat) &&
      Number.isFinite(carPosition.lon)
    ) {
      const pt = projectPoint(carPosition.lat, carPosition.lon, isChina);
      L.marker(pt, { icon: carIcon() }).addTo(group);
      bounds.push(pt);
    }

    for (const m of markers) {
      if (!Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
      const pt = projectPoint(m.lat, m.lon, isChina);
      const marker = L.marker(pt, {
        icon: m.kind === 'car' ? carIcon() : pinIcon(m.kind || 'charger', m.selected),
      }).addTo(group);
      if (m.label) {
        marker.bindTooltip(m.sublabel ? `${m.label} · ${m.sublabel}` : m.label, {
          direction: 'top',
          offset: [0, -8],
        });
      }
      if (onSelectMarker) {
        marker.on('click', () => onSelectMarker(m));
      }
      bounds.push(pt);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], zoom);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 16 });
    }
  }, [
    carPosition,
    trackSegments,
    markers,
    isChina,
    onSelectMarker,
    zoom,
    trackColor,
    trackOpacity,
    trackWeight,
  ]);

  // Update chart-synced cursor point separately (no fitBounds/pan)
  useEffect(() => {
    const cursorGroup = cursorLayerRef.current;
    if (!cursorGroup) return;
    cursorGroup.clearLayers();
    if (highlightPoint && highlightPoint[0] != null && highlightPoint[1] != null) {
      const pt = projectPoint(highlightPoint[0], highlightPoint[1], isChina);
      L.marker(pt, { icon: cursorIcon(), interactive: false }).addTo(cursorGroup);
    }
  }, [highlightPoint, isChina]);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-border-subtle ${heightClassName}`}
    >
      <div ref={containerRef} className="w-full h-full z-0" />
      {!isChina && (
        <div className="absolute top-2.5 right-2.5 z-[400] flex items-center rounded-lg border border-border-subtle bg-elevated/90 backdrop-blur-xs p-0.5 text-[11px] font-medium shadow-xs">
          <button
            type="button"
            onClick={() => setIntlOverride('carto')}
            className={`px-2 py-0.5 rounded-md cursor-pointer ${
              intlOverride === 'carto' ? 'bg-brand text-white' : 'text-ink-2 hover:text-ink-1'
            }`}
          >
            Carto
          </button>
          <button
            type="button"
            onClick={() => setIntlOverride('osm')}
            className={`px-2 py-0.5 rounded-md cursor-pointer ${
              intlOverride === 'osm' ? 'bg-brand text-white' : 'text-ink-2 hover:text-ink-1'
            }`}
          >
            OSM
          </button>
        </div>
      )}
    </div>
  );
}
export default RouteMapCanvas;
