import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Minus,
  Plus,
  Route,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  CircleMarker,
  ImageOverlay,
  MapContainer,
  Marker,
  Pane,
  Polygon,
  Polyline,
  Rectangle,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import type { ImageMetadata, LandingCandidate, RiskClass, RiskGrid } from '../../app/types/contracts';
import {
  applyAffine2D,
  clampLatLngToImageBounds,
  clampPxToRaster,
  imagePxToLeafletLatLng,
  invertAffine2D,
  isLatLngInsideImageBounds,
  leafletLatLngToImagePx,
  normalizeLatLngInBounds,
  pixelBboxToLeafletBounds,
  resolveViewerFrame,
  riskCellToLeafletBounds,
  type LunarAffine2D,
} from './coordinates';
import type { AutonomousFailsafeEvaluation } from './autonomousFailsafe';
import type { RecommendedLandingZone } from './landingZones';
import {
  computeBoulderShadowPolygons,
  computeCrossSectionProfile,
  findPsrCavities,
  renderDensityHeatmapDataUrl,
  type DivertCorridor,
  type MapLatLng,
} from './lunarAnalytics';
import { hasReliableGsd, resolveFootprintRadiiPx } from './missionTools';
import { sampleImageLuminanceGrid, type LuminanceGrid } from './rasterSampling';
import { TerrainCrossSectionPanel } from './TerrainCrossSectionPanel';
import {
  computeTraverseHazardProfile,
  TRAVERSE_CORRIDOR_RADIUS_M,
  type TraverseLatLng,
} from './traverse';
import type {
  DetectionWithGeo,
  FootprintProbe,
  ImageAdjustments,
  MapLayerState,
  MapToolMode,
  RiskCellWithBounds,
  SelectedMapFeature,
} from './types';

interface LeafletMapCanvasProps {
  imageMetadata: ImageMetadata;
  previewUrl: string;
  detections: DetectionWithGeo[];
  riskGrid: RiskGrid | null;
  layers: MapLayerState;
  selected: SelectedMapFeature;
  hoveredDetectionId?: string | null;
  toolMode: MapToolMode;
  footprintProbe: FootprintProbe | null;
  traverseWaypointsPx: Array<[number, number]>;
  traverseCorridorHalfWidthPx: number;
  landingCandidates?: LandingCandidate[];
  selectedCandidateId?: string | null;
  imageAdjustments: ImageAdjustments;
  fitSignal?: number;
  splitCompare?: boolean;
  traverseMode?: boolean;
  onChangeTraverseMode?: (active: boolean) => void;
  crossSectionMode?: boolean;
  onChangeCrossSectionMode?: (active: boolean) => void;
  landingZones?: RecommendedLandingZone[];
  divertCorridors?: DivertCorridor[];
  selectedLandingZoneId?: string | null;
  focusedLandingZone?: { id: string; nonce: number } | null;
  autonomousFailsafe?: AutonomousFailsafeEvaluation | null;
  onSelect: (feature: SelectedMapFeature) => void;
  onPlaceProbe: (centerPx: [number, number]) => void;
  onAddTraverseWaypoint: (ptPx: [number, number]) => void;
  onSelectLandingCandidate?: (candidate: LandingCandidate) => void;
  onSelectLandingZone?: (zone: RecommendedLandingZone | null) => void;
}

const RISK_STYLE: Record<RiskClass, { color: string; fillColor: string }> = {
  safe: { color: '#5bb58b', fillColor: '#5bb58b' },
  caution: { color: '#dda84d', fillColor: '#dda84d' },
  unsafe: { color: '#dc685c', fillColor: '#dc685c' },
  uncertain: { color: '#a48ec7', fillColor: '#a48ec7' },
};

function pxPointToLeafletLatLng(
  px: number,
  py: number,
  metadata: ImageMetadata,
  canvasFrame: 'image_px' | 'lunar_local_m',
  affine: LunarAffine2D | null,
): [number, number] {
  if (canvasFrame === 'lunar_local_m' && affine) {
    const pt = applyAffine2D(affine, px, py);
    return [pt.y, pt.x];
  }
  return imagePxToLeafletLatLng(px, py, metadata.height_px);
}

function leafletLatLngToClampedPx(
  lat: number,
  lng: number,
  metadata: ImageMetadata,
  canvasFrame: 'image_px' | 'lunar_local_m',
  affine: LunarAffine2D | null,
): [number, number] {
  let pt: { x: number; y: number };
  if (canvasFrame === 'lunar_local_m' && affine) {
    pt = invertAffine2D(affine, lng, lat) ?? { x: 0, y: 0 };
  } else {
    pt = leafletLatLngToImagePx(lat, lng, metadata.height_px);
  }
  return [
    Math.max(0, Math.min(metadata.width_px, pt.x)),
    Math.max(0, Math.min(metadata.height_px, pt.y)),
  ];
}

function buildEllipsePolygon(
  centerPx: [number, number],
  rx: number,
  ry: number,
  metadata: ImageMetadata,
  canvasFrame: 'image_px' | 'lunar_local_m',
  affine: LunarAffine2D | null,
): [number, number][] {
  const pts: [number, number][] = [];
  const steps = 48;
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    const [x, y] = clampPxToRaster(
      centerPx[0] + rx * Math.cos(angle),
      centerPx[1] + ry * Math.sin(angle),
      metadata,
    );
    pts.push(pxPointToLeafletLatLng(x, y, metadata, canvasFrame, affine));
  }
  return pts;
}

function buildSegmentCorridorPolygon(
  aPx: [number, number],
  bPx: [number, number],
  halfWidthPx: number,
  metadata: ImageMetadata,
  canvasFrame: 'image_px' | 'lunar_local_m',
  affine: LunarAffine2D | null,
): [number, number][] | null {
  const dx = bPx[0] - aPx[0];
  const dy = bPx[1] - aPx[1];
  const len = Math.hypot(dx, dy);
  if (len <= 1e-6 || halfWidthPx <= 0) return null;
  const nx = (-dy / len) * halfWidthPx;
  const ny = (dx / len) * halfWidthPx;
  const corners: Array<[number, number]> = [
    [aPx[0] + nx, aPx[1] + ny],
    [bPx[0] + nx, bPx[1] + ny],
    [bPx[0] - nx, bPx[1] - ny],
    [aPx[0] - nx, aPx[1] - ny],
  ];
  return corners.map(([x, y]) => pxPointToLeafletLatLng(x, y, metadata, canvasFrame, affine));
}

function MapViewportController({
  imageId,
  bounds,
  fitNonce,
  focusBounds,
  landingZones,
  focusedLandingZone,
}: {
  imageId: string;
  bounds: [[number, number], [number, number]];
  fitNonce: number;
  focusBounds: [[number, number], [number, number]] | null;
  landingZones: RecommendedLandingZone[];
  focusedLandingZone: { id: string; nonce: number } | null;
}) {
  const map = useMap();
  const lastImageIdRef = useRef<string | null>(null);
  const lastFitNonceRef = useRef<number>(0);

  useEffect(() => {
    if (lastImageIdRef.current !== imageId) {
      lastImageIdRef.current = imageId;
      if (!focusedLandingZone) {
        map.fitBounds(bounds, { padding: [20, 20] });
      }
    }
  }, [map, imageId, bounds, focusedLandingZone]);

  useEffect(() => {
    if (fitNonce > lastFitNonceRef.current) {
      lastFitNonceRef.current = fitNonce;
      map.fitBounds(bounds, { padding: [20, 20] });
    }
  }, [map, fitNonce, bounds]);

  useEffect(() => {
    if (focusBounds) {
      map.fitBounds(focusBounds, { maxZoom: 3, padding: [56, 56] });
    }
  }, [map, focusBounds]);

  useEffect(() => {
    if (!focusedLandingZone) return;
    const zone = landingZones.find((z) => z.id === focusedLandingZone.id);
    if (!zone) return;
    const raf = window.requestAnimationFrame(() => {
      map.invalidateSize({ animate: false });
      map.flyToBounds(zone.leafletBounds, { padding: [70, 70], maxZoom: 3, duration: 0.55 });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [map, focusedLandingZone, landingZones]);

  return null;
}

function MapInteractionHandler({
  toolMode,
  traverseMode,
  crossSectionMode,
  imageMetadata,
  canvasFrame,
  affine,
  onCursorMove,
  onPlaceProbe,
  onAddTraverseWaypoint,
  onPlaceTraversePoint,
  onPlaceCrossSectionPoint,
  onOutOfBounds,
}: {
  toolMode: MapToolMode;
  traverseMode: boolean;
  crossSectionMode: boolean;
  imageMetadata: ImageMetadata;
  canvasFrame: 'image_px' | 'lunar_local_m';
  affine: LunarAffine2D | null;
  onCursorMove: (lat: number, lng: number) => void;
  onPlaceProbe: (centerPx: [number, number]) => void;
  onAddTraverseWaypoint: (ptPx: [number, number]) => void;
  onPlaceTraversePoint: (pt: TraverseLatLng) => void;
  onPlaceCrossSectionPoint: (pt: MapLatLng) => void;
  onOutOfBounds: (toolLabel: string) => void;
}) {
  useMapEvents({
    mousemove(e) {
      onCursorMove(e.latlng.lat, e.latlng.lng);
    },
    click(e) {
      const clickLatLng: [number, number] = [e.latlng.lat, e.latlng.lng];
      if (crossSectionMode) {
        if (!isLatLngInsideImageBounds(clickLatLng, imageMetadata, canvasFrame, affine)) {
          onOutOfBounds('Cross-Section Profiler');
          return;
        }
        onPlaceCrossSectionPoint(clickLatLng);
      } else if (traverseMode) {
        if (!isLatLngInsideImageBounds(clickLatLng, imageMetadata, canvasFrame, affine)) {
          onOutOfBounds('Traverse Planner');
          return;
        }
        onPlaceTraversePoint(clickLatLng);
      } else if (toolMode === 'probe') {
        if (!isLatLngInsideImageBounds(clickLatLng, imageMetadata, canvasFrame, affine)) {
          onOutOfBounds('Footprint Probe');
          return;
        }
        onPlaceProbe(
          leafletLatLngToClampedPx(e.latlng.lat, e.latlng.lng, imageMetadata, canvasFrame, affine),
        );
      } else if (toolMode === 'traverse') {
        if (!isLatLngInsideImageBounds(clickLatLng, imageMetadata, canvasFrame, affine)) {
          onOutOfBounds('Traverse Planner');
          return;
        }
        onAddTraverseWaypoint(
          leafletLatLngToClampedPx(e.latlng.lat, e.latlng.lng, imageMetadata, canvasFrame, affine),
        );
      }
    },
  });
  return null;
}

function MapInstanceBridge({ onMapReady }: { onMapReady: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    onMapReady(map);
  }, [map, onMapReady]);
  return null;
}

function SplitMirrorController({
  masterMap,
  bounds,
}: {
  masterMap: L.Map | null;
  bounds: [[number, number], [number, number]];
}) {
  const mirrorMap = useMap();
  useEffect(() => {
    if (!masterMap) {
      mirrorMap.fitBounds(bounds, { animate: false });
      return;
    }
    const sync = () => {
      mirrorMap.setView(masterMap.getCenter(), masterMap.getZoom(), { animate: false });
      mirrorMap.invalidateSize({ animate: false });
    };
    sync();
    masterMap.on('move zoom viewreset resize', sync);
    return () => {
      masterMap.off('move zoom viewreset resize', sync);
    };
  }, [masterMap, mirrorMap, bounds]);
  return null;
}

function DynamicScaleBar({
  imageMetadata,
  canvasFrame,
}: {
  imageMetadata: ImageMetadata;
  canvasFrame: 'image_px' | 'lunar_local_m';
}) {
  const map = useMap();
  const [bar, setBar] = useState<{ widthPx: number; label: string }>({
    widthPx: 80,
    label: '—',
  });

  useEffect(() => {
    const update = () => {
      const center = map.getCenter();
      const p1 = map.latLngToContainerPoint(center);
      const p2 = map.latLngToContainerPoint([center.lat, center.lng + 1]);
      const screenPxPerUnit = Math.abs(p2.x - p1.x);
      if (!Number.isFinite(screenPxPerUnit) || screenPxPerUnit <= 1e-6) return;

      const gsdX = hasReliableGsd(imageMetadata) ? imageMetadata.gsd_x_m_per_px! : null;
      const unitsAreMeters = canvasFrame === 'lunar_local_m' || gsdX !== null;
      const metersPerUnit = canvasFrame === 'lunar_local_m' ? 1 : (gsdX ?? 1);
      const screenPxPerDisplayUnit = screenPxPerUnit / metersPerUnit;

      const niceSteps = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
      let chosen = niceSteps[0];
      for (const step of niceSteps) {
        const w = step * screenPxPerDisplayUnit;
        if (w >= 54 && w <= 130) {
          chosen = step;
          break;
        }
        if (w < 54) chosen = step;
      }
      const widthPx = Math.max(24, Math.min(150, Math.round(chosen * screenPxPerDisplayUnit)));
      setBar({
        widthPx,
        label: `${chosen} ${unitsAreMeters ? 'm' : 'px'}`,
      });
    };

    update();
    map.on('zoomend resize moveend', update);
    return () => {
      map.off('zoomend resize moveend', update);
    };
  }, [map, imageMetadata, canvasFrame]);

  return (
    <div className="pointer-events-none flex flex-col items-end gap-1 rounded-[4px] bg-[#111317]/95 border border-white/15 px-2.5 py-1.5 font-mono text-[10px] text-[#efece3] tabular-nums shadow-lg">
      <span>{bar.label}</span>
      <div
        className="h-1.5 border-x border-b border-[#efece3]"
        style={{ width: `${bar.widthPx}px` }}
      />
    </div>
  );
}

function resolveInwardTooltipPlacement(
  pt: [number, number],
  bounds: [[number, number], [number, number]],
): { direction: 'top' | 'bottom' | 'left' | 'right'; offset: [number, number] } {
  const { normLat, normLng } = normalizeLatLngInBounds(pt, bounds);
  if (normLng < 0.16) return { direction: 'right', offset: [8, 0] };
  if (normLng > 0.84) return { direction: 'left', offset: [-8, 0] };
  if (normLat > 0.84) return { direction: 'bottom', offset: [0, 8] };
  return { direction: 'top', offset: [0, -8] };
}

function buildLzBadgeIcon(
  rank: string,
  safePct: number,
  selected: boolean,
  pos: [number, number],
  bounds: [[number, number], [number, number]],
): L.DivIcon {
  const border = selected ? '#ffffff' : '#10b981';
  const bg = selected ? '#10b981' : '#111317';
  const text = selected ? '#061510' : '#ffffff';
  const accent = selected ? '#061510' : '#10b981';
  const pctLabel = `${Math.round(safePct)}%`;
  const { normLat, normLng } = normalizeLatLngInBounds(pos, bounds);
  const ax = normLng < 0.15 ? 0 : normLng > 0.85 ? 78 : 39;
  const ay = normLat > 0.84 ? -10 : 30;

  return L.divIcon({
    className: '',
    iconSize: [78, 22],
    iconAnchor: [ax, ay],
    html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:3px;background:${bg};border:1.5px solid ${border};color:${text};font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:700;letter-spacing:0.06em;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.65);cursor:pointer;"><span style="width:6px;height:6px;border-radius:9999px;background:${accent};display:inline-block;"></span><span>${rank}</span><span style="opacity:0.85;font-weight:600;">${pctLabel}</span></div>`,
  });
}

function buildDivertBadgeIcon(
  corridor: DivertCorridor,
  selected: boolean,
  bounds: [[number, number], [number, number]],
): L.DivIcon {
  const border = selected ? '#ffffff' : '#10b981';
  const bg = selected ? 'rgba(6, 28, 21, 0.96)' : 'rgba(17, 19, 23, 0.94)';
  const hdg = `${Math.round(corridor.headingDeg).toString().padStart(3, '0')}°`;
  const { normLat, normLng } = normalizeLatLngInBounds(corridor.midpointLatLng, bounds);
  const ax = normLng < 0.22 ? 0 : normLng > 0.78 ? 188 : 94;
  const ay = normLat < 0.1 ? 24 : normLat > 0.9 ? -4 : 11;
  return L.divIcon({
    className: '',
    iconSize: [188, 22],
    iconAnchor: [ax, ay],
    html: `<div style="display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border-radius:3px;background:${bg};border:1px solid ${border};color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9.5px;font-weight:600;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.7);cursor:pointer;"><span style="color:#10b981;font-weight:700;">${corridor.zoneId}</span><span>ΔR ${corridor.deltaRM.toFixed(0)}m</span><span style="color:#94a3b8;">·</span><span>${hdg}</span><span style="color:#94a3b8;">·</span><span style="color:#38bdf8;">Δv ${corridor.deltaVMps.toFixed(2)}m/s</span></div>`,
  });
}

function buildCrossSectionTickIcon(
  label: string,
  pos: [number, number],
  bounds: [[number, number], [number, number]],
): L.DivIcon {
  const { normLat, normLng } = normalizeLatLngInBounds(pos, bounds);
  const ax = normLng < 0.14 ? 0 : normLng > 0.86 ? 44 : 22;
  const ay = normLat < 0.14 ? 22 : -6;
  return L.divIcon({
    className: '',
    iconSize: [44, 16],
    iconAnchor: [ax, ay],
    html: `<div style="display:inline-block;padding:1px 4px;border-radius:2px;background:rgba(17,19,23,0.9);border:1px solid rgba(56,189,248,0.55);color:#7dd3fc;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;font-weight:600;white-space:nowrap;">${label}</div>`,
  });
}

export function LeafletMapCanvas({
  imageMetadata,
  previewUrl,
  detections,
  riskGrid,
  layers,
  selected,
  hoveredDetectionId = null,
  toolMode,
  footprintProbe,
  traverseWaypointsPx,
  traverseCorridorHalfWidthPx,
  landingCandidates = [],
  selectedCandidateId = null,
  imageAdjustments,
  fitSignal = 0,
  splitCompare = false,
  traverseMode: controlledTraverseMode,
  onChangeTraverseMode,
  crossSectionMode: controlledCrossSectionMode,
  onChangeCrossSectionMode,
  landingZones = [],
  divertCorridors = [],
  selectedLandingZoneId,
  focusedLandingZone = null,
  autonomousFailsafe = null,
  onSelect,
  onPlaceProbe,
  onAddTraverseWaypoint,
  onSelectLandingCandidate,
  onSelectLandingZone,
}: LeafletMapCanvasProps) {
  const [cursor, setCursor] = useState<{ lat: number; lng: number } | null>(null);
  const [localFitNonce, setLocalFitNonce] = useState(0);
  const [masterMap, setMasterMap] = useState<L.Map | null>(null);
  const [splitPct, setSplitPct] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [internalTraverseMode, setInternalTraverseMode] = useState(false);
  const [traversePoints, setTraversePoints] = useState<TraverseLatLng[]>([]);
  const [internalCrossSectionMode, setInternalCrossSectionMode] = useState(false);
  const [crossSectionPoints, setCrossSectionPoints] = useState<MapLatLng[]>([]);
  const [luminanceGrid, setLuminanceGrid] = useState<LuminanceGrid | null>(null);
  const [internalSelectedLzId, setInternalSelectedLzId] = useState<string | null>(null);
  const [outOfBoundsWarning, setOutOfBoundsWarning] = useState<string | null>(null);
  const outOfBoundsTimerRef = useRef<number | null>(null);
  const mapStageRef = useRef<HTMLDivElement | null>(null);
  const combinedFitNonce = localFitNonce + fitSignal;

  useEffect(() => {
    return () => {
      if (outOfBoundsTimerRef.current !== null) {
        window.clearTimeout(outOfBoundsTimerRef.current);
      }
    };
  }, []);

  function clearOutOfBoundsWarning() {
    if (outOfBoundsTimerRef.current !== null) {
      window.clearTimeout(outOfBoundsTimerRef.current);
      outOfBoundsTimerRef.current = null;
    }
    setOutOfBoundsWarning(null);
  }

  function triggerOutOfBoundsWarning(toolLabel: string) {
    setOutOfBoundsWarning(
      `INVALID · ${toolLabel} point must be placed inside the lunar image boundary`,
    );
    if (outOfBoundsTimerRef.current !== null) {
      window.clearTimeout(outOfBoundsTimerRef.current);
    }
    outOfBoundsTimerRef.current = window.setTimeout(() => {
      setOutOfBoundsWarning(null);
      outOfBoundsTimerRef.current = null;
    }, 3200);
  }

  const activeSelectedLzId =
    selectedLandingZoneId !== undefined ? selectedLandingZoneId : internalSelectedLzId;
  const activeLandingZone = useMemo(
    () => landingZones.find((z) => z.id === activeSelectedLzId) ?? null,
    [landingZones, activeSelectedLzId],
  );

  useEffect(() => {
    if (focusedLandingZone && selectedLandingZoneId === undefined) {
      setInternalSelectedLzId(focusedLandingZone.id);
    }
  }, [focusedLandingZone, selectedLandingZoneId]);

  useEffect(() => {
    setInternalSelectedLzId(null);
  }, [imageMetadata.image_id]);

  useEffect(() => {
    let cancelled = false;
    setLuminanceGrid(null);
    if (!previewUrl) return undefined;
    sampleImageLuminanceGrid(previewUrl, 160).then((grid) => {
      if (!cancelled) setLuminanceGrid(grid);
    });
    return () => {
      cancelled = true;
    };
  }, [previewUrl, imageMetadata.image_id]);

  function handleSelectAndCenterLandingZone(zone: RecommendedLandingZone) {
    if (selectedLandingZoneId === undefined) {
      setInternalSelectedLzId(zone.id);
    }
    onSelectLandingZone?.(zone);
    masterMap?.flyToBounds(zone.leafletBounds, {
      padding: [70, 70],
      maxZoom: 3,
      duration: 0.55,
    });
  }

  const isTraverseActive = controlledTraverseMode ?? internalTraverseMode;
  const isCrossSectionActive = controlledCrossSectionMode ?? internalCrossSectionMode;

  const setTraverseActive = (next: boolean) => {
    if (next && !onChangeCrossSectionMode) {
      setInternalCrossSectionMode(false);
    }
    if (onChangeTraverseMode) {
      onChangeTraverseMode(next);
    } else {
      setInternalTraverseMode(next);
    }
  };

  const setCrossSectionActive = (next: boolean) => {
    if (next && !onChangeTraverseMode) {
      setInternalTraverseMode(false);
    }
    if (onChangeCrossSectionMode) {
      onChangeCrossSectionMode(next);
    } else {
      setInternalCrossSectionMode(next);
    }
  };

  useEffect(() => {
    setTraversePoints([]);
    setCrossSectionPoints([]);
  }, [imageMetadata.image_id]);

  const resultFrame = riskGrid?.coordinate_frame ?? imageMetadata.coordinate_frame;
  const { canvasFrame, affine, imageBounds } = useMemo(
    () => resolveViewerFrame(imageMetadata, resultFrame),
    [imageMetadata, resultFrame],
  );

  function clampInteractivePoint(
    pt: [number, number],
    toolLabel: string,
  ): [number, number] | null {
    if (!isLatLngInsideImageBounds(pt, imageMetadata, canvasFrame, affine)) {
      triggerOutOfBoundsWarning(toolLabel);
      return null;
    }
    clearOutOfBoundsWarning();
    const edgePadPx = Math.min(8, Math.min(imageMetadata.width_px, imageMetadata.height_px) * 0.015);
    return clampLatLngToImageBounds(pt, imageMetadata, canvasFrame, affine, edgePadPx);
  }

  function handlePlaceTraversePoint(pt: TraverseLatLng) {
    const clamped = clampInteractivePoint(pt, 'Traverse Planner');
    if (!clamped) return;
    setTraversePoints((prev) => (prev.length === 1 ? [prev[0], clamped] : [clamped]));
  }

  function handlePlaceCrossSectionPoint(pt: MapLatLng) {
    const clamped = clampInteractivePoint(pt, 'Cross-Section Profiler');
    if (!clamped) return;
    setCrossSectionPoints((prev) => (prev.length === 1 ? [prev[0], clamped] : [clamped]));
  }

  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: PointerEvent) => {
      const box = mapStageRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0) return;
      const pct = ((e.clientX - box.left) / box.width) * 100;
      setSplitPct(Math.max(8, Math.min(92, pct)));
    };
    const onUp = () => setDraggingSplit(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingSplit]);

  const visibleDetections = useMemo(
    () => detections.filter((d) => d.confidence >= layers.minDetectionConfidence),
    [detections, layers.minDetectionConfidence],
  );

  const visibleCells = useMemo(() => {
    if (!riskGrid || !layers.showRiskGrid) return [];
    return (riskGrid.cells as RiskCellWithBounds[]).filter(
      (cell) => layers.visibleRiskClasses[cell.class],
    );
  }, [riskGrid, layers.showRiskGrid, layers.visibleRiskClasses]);

  const focusedDetectionBounds = useMemo(() => {
    if (!selected || selected.kind !== 'detection') return null;
    const det = selected.detection;
    if (canvasFrame === 'lunar_local_m' && affine) {
      const p1 = applyAffine2D(affine, det.bbox_px[0], det.bbox_px[1]);
      const p2 = applyAffine2D(affine, det.bbox_px[2], det.bbox_px[3]);
      return [
        [Math.min(p1.y, p2.y), Math.min(p1.x, p2.x)],
        [Math.max(p1.y, p2.y), Math.max(p1.x, p2.x)],
      ] as [[number, number], [number, number]];
    }
    return pixelBboxToLeafletBounds(det.bbox_px, imageMetadata.height_px);
  }, [selected, canvasFrame, affine, imageMetadata.height_px]);

  const graticuleLines = useMemo(() => {
    if (!layers.showGraticule) return [];
    const [[minLat, minLng], [maxLat, maxLng]] = imageBounds;
    const lines: Array<[[number, number], [number, number]]> = [];
    const divisions = 4;
    for (let i = 1; i < divisions; i += 1) {
      const lat = minLat + ((maxLat - minLat) * i) / divisions;
      const lng = minLng + ((maxLng - minLng) * i) / divisions;
      lines.push([
        [lat, minLng],
        [lat, maxLng],
      ]);
      lines.push([
        [minLat, lng],
        [maxLat, lng],
      ]);
    }
    return lines;
  }, [layers.showGraticule, imageBounds]);

  const probePolygon = useMemo(() => {
    if (!footprintProbe) return null;
    const { rx, ry } = resolveFootprintRadiiPx(
      imageMetadata,
      footprintProbe.diameter,
      footprintProbe.unit,
    );
    return buildEllipsePolygon(
      footprintProbe.centerPx,
      rx,
      ry,
      imageMetadata,
      canvasFrame,
      affine,
    );
  }, [footprintProbe, imageMetadata, canvasFrame, affine]);

  const probeCenterLatLng = useMemo(() => {
    if (!footprintProbe) return null;
    return pxPointToLeafletLatLng(
      footprintProbe.centerPx[0],
      footprintProbe.centerPx[1],
      imageMetadata,
      canvasFrame,
      affine,
    );
  }, [footprintProbe, imageMetadata, canvasFrame, affine]);

  const traverseLatLngs = useMemo(
    () =>
      traverseWaypointsPx.map(([px, py]) =>
        pxPointToLeafletLatLng(px, py, imageMetadata, canvasFrame, affine),
      ),
    [traverseWaypointsPx, imageMetadata, canvasFrame, affine],
  );

  const traverseSegmentCorridors = useMemo(() => {
    const polys: [number, number][][] = [];
    for (let i = 0; i < traverseWaypointsPx.length - 1; i += 1) {
      const poly = buildSegmentCorridorPolygon(
        traverseWaypointsPx[i],
        traverseWaypointsPx[i + 1],
        traverseCorridorHalfWidthPx,
        imageMetadata,
        canvasFrame,
        affine,
      );
      if (poly) polys.push(poly);
    }
    return polys;
  }, [traverseWaypointsPx, traverseCorridorHalfWidthPx, imageMetadata, canvasFrame, affine]);

  const traverseProfile = useMemo(() => {
    if (traversePoints.length < 2) return null;
    return computeTraverseHazardProfile(
      traversePoints[0],
      traversePoints[1],
      imageMetadata,
      canvasFrame,
      affine,
      riskGrid,
      visibleDetections,
    );
  }, [traversePoints, imageMetadata, canvasFrame, affine, riskGrid, visibleDetections]);

  const crossSectionProfile = useMemo(() => {
    if (crossSectionPoints.length < 2) return null;
    return computeCrossSectionProfile(
      crossSectionPoints[0],
      crossSectionPoints[1],
      imageMetadata,
      canvasFrame,
      affine,
      riskGrid,
      visibleDetections,
      luminanceGrid,
      60,
    );
  }, [
    crossSectionPoints,
    imageMetadata,
    canvasFrame,
    affine,
    riskGrid,
    visibleDetections,
    luminanceGrid,
  ]);

  const shadowPolygons = useMemo(() => {
    if (!layers.showShadowSweep) return [];
    return computeBoulderShadowPolygons(
      visibleDetections,
      layers.sunElevationDeg,
      layers.sunAzimuthDeg,
      imageMetadata,
      canvasFrame,
      affine,
    );
  }, [
    layers.showShadowSweep,
    layers.sunElevationDeg,
    layers.sunAzimuthDeg,
    visibleDetections,
    imageMetadata,
    canvasFrame,
    affine,
  ]);

  const psrCavities = useMemo(() => {
    if (!layers.showShadowSweep || !luminanceGrid) return [];
    return findPsrCavities(
      luminanceGrid,
      layers.sunElevationDeg,
      imageMetadata,
      canvasFrame,
      affine,
    );
  }, [
    layers.showShadowSweep,
    layers.sunElevationDeg,
    luminanceGrid,
    imageMetadata,
    canvasFrame,
    affine,
  ]);

  const densityHeatmapUrl = useMemo(() => {
    if (!layers.showRockfallDensity) return null;
    return renderDensityHeatmapDataUrl(visibleDetections, imageMetadata, 160);
  }, [layers.showRockfallDensity, visibleDetections, imageMetadata]);

  const nominalCenterLatLng = useMemo(
    () =>
      pxPointToLeafletLatLng(
        imageMetadata.width_px / 2,
        imageMetadata.height_px / 2,
        imageMetadata,
        canvasFrame,
        affine,
      ),
    [imageMetadata, canvasFrame, affine],
  );

  const cursorReadout = useMemo(() => {
    if (!cursor) {
      return canvasFrame === 'lunar_local_m'
        ? 'Cursor: move over lunar_local_m scene'
        : 'Cursor: move over image_px scene';
    }
    if (canvasFrame === 'lunar_local_m') {
      return `lunar_local_m  (${cursor.lng.toFixed(2)} m, ${cursor.lat.toFixed(2)} m)`;
    }
    const px = leafletLatLngToImagePx(cursor.lat, cursor.lng, imageMetadata.height_px);
    if (affine) {
      const lunar = applyAffine2D(affine, px.x, px.y);
      return `image_px (${px.x.toFixed(1)}, ${px.y.toFixed(1)})  ·  lunar (${lunar.x.toFixed(2)} m, ${lunar.y.toFixed(2)} m)`;
    }
    return `image_px (${px.x.toFixed(1)}, ${px.y.toFixed(1)}) · unreferenced`;
  }, [cursor, canvasFrame, imageMetadata.height_px, affine]);

  const imageFilterCss = `contrast(${imageAdjustments.contrast}%) brightness(${imageAdjustments.brightness}%)${imageAdjustments.invert ? ' invert(1)' : ''}`;

  return (
    <div
      className={`ms-nac-map h-full w-full flex flex-col relative rounded-[6px] overflow-hidden border border-white/[0.14] bg-black ${
        toolMode !== 'select' || isTraverseActive || isCrossSectionActive ? 'ms-map-crosshair' : ''
      }`}
    >
      <div ref={mapStageRef} className="relative flex-1 min-h-[260px] lg:min-h-[480px] w-full">
        <style>{`
          .ms-nac-map .leaflet-image-layer { filter: ${imageFilterCss}; }
          .ms-map-crosshair .leaflet-container { cursor: crosshair !important; }
        `}</style>

        {/* Top-right NASA matte-carbon zoom & fit controls */}
        <div className="absolute top-3 right-3 z-[500] flex flex-col gap-1 p-1 rounded-[6px] bg-[#111317]/95 backdrop-blur-md border border-white/[0.14] shadow-lg">
          <button
            type="button"
            onClick={() => masterMap?.zoomIn()}
            className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => masterMap?.zoomOut()}
            className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setLocalFitNonce((n) => n + 1)}
            className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
            title="Fit NAC image to viewport (F)"
            aria-label="Fit NAC image to viewport"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#d83933]" />
          </button>
          <button
            type="button"
            onClick={() => setTraverseActive(!isTraverseActive)}
            aria-pressed={isTraverseActive}
            className={`w-7 h-7 rounded-[4px] flex items-center justify-center transition cursor-pointer ${
              isTraverseActive
                ? 'bg-[#d83933] text-white'
                : 'text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
            title="Toggle Point-to-Point Traverse Planner"
            aria-label="Toggle Traverse Planner"
          >
            <Route className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCrossSectionActive(!isCrossSectionActive)}
            aria-pressed={isCrossSectionActive}
            className={`w-7 h-7 rounded-[4px] flex items-center justify-center transition cursor-pointer ${
              isCrossSectionActive
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
            title="Toggle Elevation & Hazard Cross-Section Profiler"
            aria-label="Toggle Cross-Section Profiler"
          >
            <Activity className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Non-dismissible Autonomous Failsafe Status & Propulsion Alert Banner */}
        {autonomousFailsafe && (
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-auto absolute top-3 left-3 right-14 z-[510] flex flex-wrap items-center justify-between gap-2 rounded-[6px] border px-3 py-1.5 font-mono text-[10.5px] shadow-xl backdrop-blur-md ${
              autonomousFailsafe.severity === 'critical'
                ? 'bg-rose-950/95 border-[#d83933] text-rose-100'
                : autonomousFailsafe.severity === 'divert'
                  ? 'bg-amber-950/95 border-amber-400/80 text-amber-100'
                  : 'bg-[#111317]/95 border-emerald-500/55 text-emerald-100'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {autonomousFailsafe.severity === 'nominal' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : autonomousFailsafe.severity === 'critical' ? (
                <ShieldAlert className="w-4 h-4 text-[#ff6b66] shrink-0 animate-pulse" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              )}
              <div className="min-w-0 flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-bold tracking-wide text-white">
                    {autonomousFailsafe.stateLabel}
                  </span>
                  {autonomousFailsafe.divertStatus &&
                    autonomousFailsafe.severity !== 'critical' && (
                      <span className="text-[#10b981] font-semibold">
                        · {autonomousFailsafe.divertStatus}
                      </span>
                    )}
                </div>
                {autonomousFailsafe.active && (
                  <div
                    className={`text-[10px] font-semibold ${
                      autonomousFailsafe.severity === 'critical'
                        ? 'text-rose-200'
                        : 'text-amber-200'
                    }`}
                  >
                    {autonomousFailsafe.throttleAdvisory}
                  </div>
                )}
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-[3px] bg-black/60 border border-white/15 px-2 py-0.5 text-[9.5px] uppercase tracking-[0.12em] text-emerald-300 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Auto-Failsafe: ON
            </span>
          </div>
        )}

        {/* Prominent Red INVALID Alert Banner for Out-of-Bounds Placement */}
        {outOfBoundsWarning && (
          <div
            role="alert"
            className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-[520] max-w-[calc(100%-2rem)] rounded-[4px] bg-rose-950/95 border border-[#d83933] px-3 py-1.5 font-mono text-[11px] font-semibold text-rose-100 shadow-2xl flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-[#ff6b66] shrink-0" />
            <span>{outOfBoundsWarning}</span>
          </div>
        )}

        {/* Active Mode Indicator */}
        {(toolMode !== 'select' || isTraverseActive || isCrossSectionActive) && (
          <div
            className={`pointer-events-none absolute ${
              outOfBoundsWarning ? 'top-28' : autonomousFailsafe ? 'top-16' : 'top-14'
            } left-1/2 -translate-x-1/2 z-[450] px-3 py-1 rounded-[4px] bg-[#111317]/95 border text-[11px] font-mono text-slate-100 shadow-lg ${
              isCrossSectionActive ? 'border-sky-400/75' : 'border-[#d83933]/70'
            }`}
          >
            {isCrossSectionActive
              ? crossSectionPoints.length === 1
                ? 'CROSS-SECTION PROFILER · Point A locked — click Point B to sample relief & boulders'
                : 'CROSS-SECTION PROFILER · Click Point A and Point B anywhere on map'
              : isTraverseActive
                ? 'TRAVERSE PLANNER · Click two points on the map for START & WAYPOINT'
                : toolMode === 'probe'
                  ? 'Click map to position landing footprint probe'
                  : 'Click map to drop rover traverse waypoints'}
          </div>
        )}

        {/* Bottom-Left Traverse HUD Card */}
        {(isTraverseActive || traversePoints.length > 0) && (
          <div className="absolute bottom-3 left-3 z-[500] max-w-[330px] w-[calc(100%-1.5rem)] sm:w-[310px] pointer-events-auto rounded-[6px] bg-[#111317]/95 backdrop-blur-md border border-white/15 px-3 py-2.5 text-[11px] text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#d83933]" />
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-300">
                  Traverse Profile
                </span>
              </div>
              {traversePoints.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTraversePoints([])}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-black border border-white/20 hover:border-[#d83933] text-[10px] font-mono text-slate-200 hover:text-white transition cursor-pointer"
                >
                  <X className="w-3 h-3 text-[#d83933]" />
                  <span>Clear Path</span>
                </button>
              )}
            </div>

            {traversePoints.length === 0 ? (
              <p className="mt-2 text-[11px] text-slate-300 leading-snug">
                Click any point on the 2D map to place <span className="font-mono text-white">START</span>.
              </p>
            ) : traversePoints.length === 1 ? (
              <p className="mt-2 text-[11px] text-slate-300 leading-snug">
                <span className="font-mono text-[#ff8b86]">START</span> pinned. Click a second
                point for <span className="font-mono text-white">WAYPOINT</span>.
              </p>
            ) : (
              traverseProfile && (
                <div className="mt-2 flex flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[11px] text-slate-400">Traverse Distance</span>
                    <span className="font-mono text-sm font-semibold text-white tabular-nums">
                      {traverseProfile.distanceM.toFixed(1)} m
                    </span>
                  </div>

                  {/* Segmented Risk Crossing Bar */}
                  <div className="h-1.5 w-full rounded-[2px] bg-black/80 overflow-hidden flex">
                    <div
                      className="bg-emerald-500 h-full"
                      style={{ width: `${traverseProfile.safePct}%` }}
                    />
                    <div
                      className="bg-amber-400 h-full"
                      style={{ width: `${traverseProfile.cautionPct}%` }}
                    />
                    <div
                      className="bg-[#d83933] h-full"
                      style={{ width: `${traverseProfile.unsafePct}%` }}
                    />
                    <div
                      className="bg-violet-500 h-full"
                      style={{ width: `${traverseProfile.uncertainPct}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] tabular-nums">
                    <div className="rounded-[3px] bg-black/60 border border-white/10 px-1.5 py-1">
                      <div className="text-emerald-400">SAFE</div>
                      <div className="text-white font-semibold">
                        {traverseProfile.safePct.toFixed(0)}%
                      </div>
                    </div>
                    <div className="rounded-[3px] bg-black/60 border border-white/10 px-1.5 py-1">
                      <div className="text-amber-300">CAUTION</div>
                      <div className="text-white font-semibold">
                        {traverseProfile.cautionPct.toFixed(0)}%
                      </div>
                    </div>
                    <div className="rounded-[3px] bg-black/60 border border-white/10 px-1.5 py-1">
                      <div className="text-[#ff8b86]">UNSAFE</div>
                      <div className="text-white font-semibold">
                        {traverseProfile.unsafePct.toFixed(0)}%
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/10">
                    <span className="text-slate-400">
                      Boulders within {TRAVERSE_CORRIDOR_RADIUS_M} m corridor
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        traverseProfile.corridorBoulderCount > 0 ? 'text-[#ff8b86]' : 'text-emerald-300'
                      }`}
                    >
                      {traverseProfile.corridorBoulderCount}
                    </span>
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {/* Selected Safe-Landing Zone Telemetry Card */}
        {activeLandingZone && (
          <div
            className={`absolute ${
              isTraverseActive || traversePoints.length > 0 ? 'top-16 left-3' : 'bottom-3 left-3'
            } z-[505] max-w-[320px] w-[calc(100%-1.5rem)] sm:w-[295px] pointer-events-auto rounded-[6px] bg-[#111317]/95 backdrop-blur-md border border-[#10b981]/60 px-3 py-2.5 text-[11px] text-slate-100 shadow-2xl`}
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 rounded-[3px] bg-[#10b981] text-[#051811] font-mono text-[10px] font-bold tracking-wider">
                  {activeLandingZone.rank}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-emerald-300">
                  Recommended Divert Pad
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (selectedLandingZoneId === undefined) setInternalSelectedLzId(null);
                  onSelectLandingZone?.(null);
                }}
                aria-label="Close safe pad readout"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-y-1 gap-x-2 font-mono text-[11px] tabular-nums">
              <dt className="text-slate-400">Safe Pad</dt>
              <dd className="text-right font-semibold text-[#10b981]">
                {activeLandingZone.safePct.toFixed(0)}% Clear ({activeLandingZone.safeCells}/9)
              </dd>
              <dt className="text-slate-400">Boulder Clearance</dt>
              <dd className="text-right font-semibold text-white">
                {activeLandingZone.nearestBoulderM !== null
                  ? `${activeLandingZone.nearestBoulderM.toFixed(1)} m`
                  : 'No boulders'}
              </dd>
              <dt className="text-slate-400">Center (px)</dt>
              <dd className="text-right text-slate-300">
                {activeLandingZone.centerPx[0].toFixed(0)}, {activeLandingZone.centerPx[1].toFixed(0)}
              </dd>
              <dt className="text-slate-400">Lunar (m)</dt>
              <dd className="text-right text-slate-300">
                {activeLandingZone.centerLunarM[0].toFixed(1)}, {activeLandingZone.centerLunarM[1].toFixed(1)}
              </dd>
            </dl>
          </div>
        )}

        {/* Bottom-right Legend */}
        <div className="pointer-events-none absolute bottom-3 right-3 z-[450] flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5 px-2.5 py-1 rounded-[4px] bg-[#111317]/95 border border-white/15 text-[11px] font-mono text-[#94a3b8] shadow-lg">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#5bb58b]" /> safe
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#dda84d]" /> caution
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#dc685c]" /> unsafe
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#a48ec7]" /> uncertain
            </span>
            <span className="inline-flex items-center gap-1.5 border-l border-white/15 pl-2.5 text-[#efece3]">
              <span className="w-2.5 h-2.5 border border-[#4cc9f0] bg-[#4cc9f0]/15 inline-block" /> boulder
            </span>
            {landingZones.length > 0 && (
              <span className="inline-flex items-center gap-1.5 border-l border-white/15 pl-2.5 text-emerald-300">
                <span className="w-2.5 h-2.5 border border-dashed border-[#10b981] bg-[#10b981]/20 inline-block" /> LZ pad
              </span>
            )}
            {layers.showShadowSweep && (
              <span className="inline-flex items-center gap-1.5 border-l border-white/15 pl-2.5 text-indigo-300">
                <span className="w-2.5 h-2.5 bg-indigo-400/35 border border-indigo-400 inline-block" /> PSR / shadow
              </span>
            )}
            {layers.showRockfallDensity && (
              <span className="inline-flex items-center gap-1.5 border-l border-white/15 pl-2.5 text-amber-300">
                <span className="w-2.5 h-2.5 bg-gradient-to-r from-[#38bdf8] via-[#f59e0b] to-[#d83933] inline-block rounded-[2px]" /> ejecta density
              </span>
            )}
            {divertCorridors.length > 0 && (
              <span className="inline-flex items-center gap-1.5 border-l border-white/15 pl-2.5 text-sky-300">
                <span className="w-3 border-t border-dashed border-[#38bdf8] inline-block" /> divert Δv
              </span>
            )}
          </div>
        </div>

        {/* Synchronized Split-Compare Raw Orbiter Layer */}
        {splitCompare && (
          <>
            <div
              className="pointer-events-none absolute inset-0 z-[415]"
              style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
            >
              <MapContainer
                crs={L.CRS.Simple}
                bounds={imageBounds}
                minZoom={-4}
                maxZoom={6}
                zoomSnap={0.25}
                zoomControl={false}
                dragging={false}
                scrollWheelZoom={false}
                doubleClickZoom={false}
                boxZoom={false}
                keyboard={false}
                attributionControl={false}
                className="h-full w-full"
                style={{ background: '#04070d' }}
              >
                <SplitMirrorController masterMap={masterMap} bounds={imageBounds} />
                <ImageOverlay url={previewUrl} bounds={imageBounds} opacity={1} />
              </MapContainer>
            </div>

            {/* Draggable Split Divider Handle */}
            <div
              className="absolute top-0 bottom-0 z-[455] w-0.5 bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.8)] cursor-ew-resize"
              style={{ left: `${splitPct}%` }}
              onPointerDown={(e) => {
                e.preventDefault();
                setDraggingSplit(true);
              }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 px-1.5 py-1 rounded bg-[#071324] border border-sky-400 text-[10px] font-mono text-sky-300 shadow-lg whitespace-nowrap">
                ‹ ›
              </div>
            </div>

            <div className="pointer-events-none absolute bottom-12 left-3 z-[455] px-2 py-0.5 rounded bg-[#071324]/90 border border-slate-700 font-mono text-[10px] text-slate-200">
              RAW ORBITER
            </div>
            <div className="pointer-events-none absolute bottom-12 right-3 z-[455] px-2 py-0.5 rounded bg-[#071324]/90 border border-sky-400/40 font-mono text-[10px] text-sky-300">
              YOLO + HAZARD + GEMINI
            </div>
          </>
        )}

        <MapContainer
          crs={L.CRS.Simple}
          bounds={imageBounds}
          minZoom={-4}
          maxZoom={6}
          zoomSnap={0.25}
          zoomControl={false}
          preferCanvas
          attributionControl={false}
          className="h-full w-full"
          style={{ background: '#000000' }}
        >
          <MapInstanceBridge onMapReady={setMasterMap} />
          <MapViewportController
            imageId={imageMetadata.image_id}
            bounds={imageBounds}
            fitNonce={combinedFitNonce}
            focusBounds={focusedDetectionBounds}
            landingZones={landingZones}
            focusedLandingZone={focusedLandingZone}
          />
        <MapInteractionHandler
          toolMode={toolMode}
          traverseMode={isTraverseActive}
          crossSectionMode={isCrossSectionActive}
          imageMetadata={imageMetadata}
          canvasFrame={canvasFrame}
          affine={affine}
          onCursorMove={(lat, lng) => setCursor({ lat, lng })}
          onPlaceProbe={(pt) => {
            clearOutOfBoundsWarning();
            onPlaceProbe(pt);
          }}
          onAddTraverseWaypoint={(pt) => {
            clearOutOfBoundsWarning();
            onAddTraverseWaypoint(pt);
          }}
          onPlaceTraversePoint={handlePlaceTraversePoint}
          onPlaceCrossSectionPoint={handlePlaceCrossSectionPoint}
          onOutOfBounds={triggerOutOfBoundsWarning}
        />
        <div className="pointer-events-none absolute bottom-12 right-3 z-[450]">
          <DynamicScaleBar imageMetadata={imageMetadata} canvasFrame={canvasFrame} />
        </div>

        {layers.showImage && (
          <ImageOverlay url={previewUrl} bounds={imageBounds} opacity={layers.imageOpacity} />
        )}

        {/* Rockfall / Ejecta Kernel-Density Heatmap Overlay */}
        {layers.showRockfallDensity && densityHeatmapUrl && (
          <Pane name="rockfallDensityPane" style={{ zIndex: 430 }}>
            <ImageOverlay
              url={densityHeatmapUrl}
              bounds={imageBounds}
              opacity={0.78}
              pane="rockfallDensityPane"
            />
          </Pane>
        )}

        {/* Polar Sun-Angle Shadow Sweep & PSR / Low-Illumination Cavity Risks */}
        {layers.showShadowSweep && (
          <Pane name="shadowSweepPane" style={{ zIndex: 445 }}>
            {psrCavities.map((psr) => (
              <Rectangle
                key={psr.id}
                bounds={psr.bounds}
                pane="shadowSweepPane"
                pathOptions={{
                  color: '#818cf8',
                  weight: 1,
                  dashArray: '4 3',
                  fillColor: '#312e81',
                  fillOpacity: 0.34,
                  interactive: !isTraverseActive && !isCrossSectionActive,
                }}
              >
                <Tooltip sticky>
                  <span className="font-mono text-[11px]">
                    PSR / Low-Illumination Risk · Elev {layers.sunElevationDeg}° · Lum{' '}
                    {(psr.meanLuminance * 100).toFixed(0)}%
                  </span>
                </Tooltip>
              </Rectangle>
            ))}
            {shadowPolygons.map((shadow) => (
              <Polygon
                key={`shadow_${shadow.detectionId}`}
                positions={shadow.positions}
                pane="shadowSweepPane"
                pathOptions={{
                  color: '#38bdf8',
                  weight: 0.75,
                  opacity: 0.55,
                  fillColor: '#020617',
                  fillOpacity: 0.68,
                  interactive: !isTraverseActive && !isCrossSectionActive,
                }}
              >
                <Tooltip sticky>
                  <span className="font-mono text-[11px]">
                    Projected Shadow · {shadow.shadowLengthM.toFixed(1)} m @{' '}
                    {layers.sunElevationDeg}° elev / {layers.sunAzimuthDeg}° az
                  </span>
                </Tooltip>
              </Polygon>
            ))}
          </Pane>
        )}

        {graticuleLines.map((line, idx) => (
          <Polyline
            key={idx}
            positions={line}
            pathOptions={{
              color: '#e8e2d2',
              weight: 1,
              opacity: 0.14,
              dashArray: '4 4',
              interactive: false,
            }}
          />
        ))}

        {visibleCells.map((cell) => {
          const cellBounds = riskCellToLeafletBounds(
            cell,
            riskGrid?.cell_size_m ?? 10,
            imageMetadata,
            riskGrid?.coordinate_frame ?? canvasFrame,
            canvasFrame,
            affine,
          );
          const isSelected =
            selected?.kind === 'risk_cell' && selected.cell.cell_id === cell.cell_id;
          const style = RISK_STYLE[cell.class];

          return (
            <Rectangle
              key={cell.cell_id}
              bounds={cellBounds}
              pathOptions={{
                color: isSelected ? '#efece3' : style.color,
                weight: isSelected ? 2 : 1,
                fillColor: style.fillColor,
                fillOpacity: isSelected ? Math.min(0.7, layers.riskOpacity + 0.2) : layers.riskOpacity,
              }}
              eventHandlers={{
                click: (e) => {
                  if (isCrossSectionActive) {
                    L.DomEvent.stopPropagation(e);
                    handlePlaceCrossSectionPoint([e.latlng.lat, e.latlng.lng]);
                    return;
                  }
                  if (isTraverseActive) {
                    L.DomEvent.stopPropagation(e);
                    handlePlaceTraversePoint([e.latlng.lat, e.latlng.lng]);
                    return;
                  }
                  if (toolMode === 'select') onSelect({ kind: 'risk_cell', cell });
                },
              }}
            >
              {toolMode === 'select' && !isTraverseActive && !isCrossSectionActive && (
                <Tooltip sticky>
                  <span className="font-mono text-[11px]">
                    {cell.cell_id} · {cell.class.toUpperCase()} · {cell.boulder_count} boulders
                    {cell.max_size_m !== null ? ` · max ${cell.max_size_m.toFixed(2)} m` : ''}
                  </span>
                </Tooltip>
              )}
            </Rectangle>
          );
        })}

        {layers.showDetections &&
          visibleDetections.map((det) => {
            const boxBounds =
              canvasFrame === 'lunar_local_m' && affine
                ? (() => {
                    const p1 = applyAffine2D(affine, det.bbox_px[0], det.bbox_px[1]);
                    const p2 = applyAffine2D(affine, det.bbox_px[2], det.bbox_px[3]);
                    return [
                      [Math.min(p1.y, p2.y), Math.min(p1.x, p2.x)],
                      [Math.max(p1.y, p2.y), Math.max(p1.x, p2.x)],
                    ] as [[number, number], [number, number]];
                  })()
                : pixelBboxToLeafletBounds(det.bbox_px, imageMetadata.height_px);

            const centerLatLng: [number, number] =
              canvasFrame === 'lunar_local_m' && det.position.frame === 'lunar_local_m'
                ? [det.position.y, det.position.x]
                : [
                    imageMetadata.height_px - (det.bbox_px[1] + det.bbox_px[3]) / 2,
                    (det.bbox_px[0] + det.bbox_px[2]) / 2,
                  ];

            const isSelected =
              selected?.kind === 'detection' &&
              selected.detection.detection_id === det.detection_id;
            const isHovered = hoveredDetectionId === det.detection_id;
            const active = isSelected || isHovered;

            return (
              <span key={det.detection_id}>
                <Rectangle
                  bounds={boxBounds}
                  pathOptions={{
                    color: active ? '#efece3' : det.position.uncertain ? '#38bdf8' : '#4cc9f0',
                    weight: active ? 2.5 : 1,
                    fillOpacity: active ? 0.25 : 0.06,
                  }}
                  eventHandlers={{
                    click: (e) => {
                      if (isCrossSectionActive) {
                        L.DomEvent.stopPropagation(e);
                        handlePlaceCrossSectionPoint([e.latlng.lat, e.latlng.lng]);
                        return;
                      }
                      if (isTraverseActive) {
                        L.DomEvent.stopPropagation(e);
                        handlePlaceTraversePoint([e.latlng.lat, e.latlng.lng]);
                        return;
                      }
                      if (toolMode === 'select') onSelect({ kind: 'detection', detection: det });
                    },
                  }}
                >
                  {toolMode === 'select' && !isTraverseActive && !isCrossSectionActive && (
                    <Tooltip sticky>
                      <span className="font-mono text-[11px]">
                        {det.estimated_size_m !== null
                          ? `~${det.estimated_size_m.toFixed(2)} m`
                          : 'Size N/A'}{' '}
                        · {(det.confidence * 100).toFixed(0)}%
                      </span>
                    </Tooltip>
                  )}
                </Rectangle>
                {active && (
                  <CircleMarker
                    center={centerLatLng}
                    radius={4.5}
                    pathOptions={{
                      color: '#efece3',
                      fillColor: det.position.uncertain ? '#a48ec7' : '#38bdf8',
                      fillOpacity: 0.95,
                    }}
                    eventHandlers={{
                      click: (e) => {
                        if (isCrossSectionActive) {
                          L.DomEvent.stopPropagation(e);
                          handlePlaceCrossSectionPoint([e.latlng.lat, e.latlng.lng]);
                          return;
                        }
                        if (isTraverseActive) {
                          L.DomEvent.stopPropagation(e);
                          handlePlaceTraversePoint([e.latlng.lat, e.latlng.lng]);
                          return;
                        }
                        if (toolMode === 'select') onSelect({ kind: 'detection', detection: det });
                      },
                    }}
                  />
                )}
              </span>
            );
          })}

        {/* Joint ML + Gemini Candidate Landing Zones */}
        {layers.showLandingZones &&
          landingCandidates.map((cand) => {
            const poly = buildEllipsePolygon(
              cand.center_px,
              cand.radius_px_x,
              cand.radius_px_y,
              imageMetadata,
              canvasFrame,
              affine,
            );
            const centerLatLng = pxPointToLeafletLatLng(
              cand.center_px[0],
              cand.center_px[1],
              imageMetadata,
              canvasFrame,
              affine,
            );
            const isSelected = selectedCandidateId === cand.candidate_id;
            const zoneColor =
              cand.final_verdict === 'joint_recommended'
                ? '#5bb58b'
                : cand.final_verdict === 'conditional'
                  ? '#dda84d'
                  : '#dc685c';
            const isWinner = cand.joint_rank === 1 && cand.final_verdict !== 'unsafe';
            return (
              <span key={`landing_${cand.candidate_id}`}>
                <Polygon
                  positions={poly}
                  pathOptions={{
                    color: isSelected ? '#efece3' : zoneColor,
                    weight: isSelected || isWinner ? 3 : 2,
                    dashArray: cand.final_verdict === 'unsafe' ? '5 4' : undefined,
                    fillColor: zoneColor,
                    fillOpacity: isSelected ? 0.24 : isWinner ? 0.16 : 0.08,
                  }}
                  eventHandlers={{
                    click: (e) => {
                      if (isCrossSectionActive) {
                        L.DomEvent.stopPropagation(e);
                        handlePlaceCrossSectionPoint([e.latlng.lat, e.latlng.lng]);
                        return;
                      }
                      if (isTraverseActive) {
                        L.DomEvent.stopPropagation(e);
                        handlePlaceTraversePoint([e.latlng.lat, e.latlng.lng]);
                        return;
                      }
                      if (toolMode === 'select') onSelectLandingCandidate?.(cand);
                    },
                  }}
                >
                  <Tooltip sticky>
                    <span className="font-mono text-[11px]">
                      #{cand.joint_rank} {cand.candidate_id} · Joint {cand.joint_score.toFixed(1)} (ML{' '}
                      {cand.ml_score.toFixed(0)} / Gemini {cand.gemini_score.toFixed(0)})
                      {cand.vetoed_by ? ` · VETO:${cand.vetoed_by.toUpperCase()}` : ''}
                    </span>
                  </Tooltip>
                </Polygon>
                <CircleMarker
                  center={centerLatLng}
                  radius={isWinner ? 5 : 3.5}
                  pathOptions={{
                    color: '#0f100e',
                    fillColor: zoneColor,
                    fillOpacity: 1,
                    weight: 1.5,
                  }}
                  eventHandlers={{
                    click: (e) => {
                      if (isCrossSectionActive) {
                        L.DomEvent.stopPropagation(e);
                        handlePlaceCrossSectionPoint([e.latlng.lat, e.latlng.lng]);
                        return;
                      }
                      if (isTraverseActive) {
                        L.DomEvent.stopPropagation(e);
                        handlePlaceTraversePoint([e.latlng.lat, e.latlng.lng]);
                        return;
                      }
                      if (toolMode === 'select') onSelectLandingCandidate?.(cand);
                    },
                  }}
                >
                  {(isWinner || isSelected) && (
                    <Tooltip permanent direction="top" offset={[0, -6]}>
                      <span className="font-mono text-[10px]">
                        {cand.candidate_id} ★ {cand.joint_score.toFixed(0)}
                      </span>
                    </Tooltip>
                  )}
                </CircleMarker>
              </span>
            );
          })}

        {/* Landing Footprint Probe */}
        {probePolygon && (
          <Polygon
            positions={probePolygon}
            pathOptions={{
              color: '#d9905b',
              weight: 2,
              dashArray: '6 4',
              fillColor: '#d9905b',
              fillOpacity: 0.12,
              interactive: false,
            }}
          />
        )}
        {probeCenterLatLng && (
          <CircleMarker
            center={probeCenterLatLng}
            radius={4}
            pathOptions={{
              color: '#efece3',
              fillColor: '#d9905b',
              fillOpacity: 1,
              weight: 1.5,
              interactive: false,
            }}
          />
        )}

        {/* Pinpoint Crater-Rim & Fuel-Divert Guidance Corridors (SLIM / LHDAC-inspired) */}
        {divertCorridors.length > 0 && (
          <Pane name="divertCorridorPane" style={{ zIndex: 462 }}>
            <CircleMarker
              center={nominalCenterLatLng}
              radius={6}
              pane="divertCorridorPane"
              pathOptions={{
                color: '#efece3',
                fillColor: '#d83933',
                fillOpacity: 0.95,
                weight: 2,
                interactive: !isTraverseActive && !isCrossSectionActive,
              }}
            >
              <Tooltip sticky>
                <span className="font-mono text-[11px]">
                  NOMINAL TARGET · Hazardous / Divert Required
                </span>
              </Tooltip>
            </CircleMarker>

            {divertCorridors.map((corridor) => {
              const targetZone = landingZones.find((z) => z.id === corridor.zoneId);
              const isSelected =
                activeSelectedLzId === corridor.zoneId ||
                focusedLandingZone?.id === corridor.zoneId;
              const handleCorridorClick = (e: L.LeafletMouseEvent) => {
                L.DomEvent.stopPropagation(e);
                if (isCrossSectionActive) {
                  handlePlaceCrossSectionPoint([e.latlng.lat, e.latlng.lng]);
                  return;
                }
                if (isTraverseActive) {
                  handlePlaceTraversePoint([e.latlng.lat, e.latlng.lng]);
                  return;
                }
                if (targetZone) {
                  handleSelectAndCenterLandingZone(targetZone);
                }
              };

              return (
                <span key={`divert_${corridor.zoneId}`}>
                  <Polyline
                    positions={[corridor.fromLatLng, corridor.toLatLng]}
                    pane="divertCorridorPane"
                    pathOptions={{
                      color: isSelected
                        ? '#ffffff'
                        : corridor.zoneId === 'LZ-1'
                          ? '#10b981'
                          : '#38bdf8',
                      weight: isSelected ? 3 : 2,
                      dashArray: '7 5',
                      opacity: isSelected ? 0.98 : 0.85,
                    }}
                    eventHandlers={{ click: handleCorridorClick }}
                  >
                    {!isTraverseActive && !isCrossSectionActive && (
                      <Tooltip sticky>
                        <span className="font-mono text-[11px]">
                          Divert {corridor.zoneId} · ΔR {corridor.deltaRM.toFixed(1)} m ·{' '}
                          {Math.round(corridor.headingDeg)}° · Δv {corridor.deltaVMps.toFixed(2)} m/s ·
                          TRN: {corridor.landmarkLock}
                        </span>
                      </Tooltip>
                    )}
                  </Polyline>
                  <Marker
                    position={corridor.midpointLatLng}
                    pane="divertCorridorPane"
                    icon={buildDivertBadgeIcon(corridor, isSelected, imageBounds)}
                    eventHandlers={{ click: handleCorridorClick }}
                  />
                </span>
              );
            })}
          </Pane>
        )}

        {/* Autonomous 3x3 Safe-Landing Zone Recommender Markers */}
        <Pane name="landingZonePane" style={{ zIndex: 465 }}>
          {landingZones.map((zone) => {
            const isSelected = activeSelectedLzId === zone.id || focusedLandingZone?.id === zone.id;
            const [[south, west], [north, east]] = zone.leafletBounds;
            const [cLat, cLng] = zone.leafletCenter;
            const halfLat = (north - south) * 0.22;
            const halfLng = (east - west) * 0.22;
            const clearanceLabel =
              zone.nearestBoulderM !== null
                ? `${zone.nearestBoulderM.toFixed(1)} m clearance`
                : 'No boulders';
            const badgeIcon = buildLzBadgeIcon(
              zone.rank,
              zone.safePct,
              isSelected,
              zone.leafletCenter,
              imageBounds,
            );

            const handleZoneClick = (e: L.LeafletMouseEvent) => {
              L.DomEvent.stopPropagation(e);
              if (isCrossSectionActive) {
                handlePlaceCrossSectionPoint([e.latlng.lat, e.latlng.lng]);
                return;
              }
              if (isTraverseActive) {
                handlePlaceTraversePoint([e.latlng.lat, e.latlng.lng]);
                return;
              }
              handleSelectAndCenterLandingZone(zone);
            };

            return (
              <span key={zone.id}>
                <Rectangle
                  bounds={zone.leafletBounds}
                  pane="landingZonePane"
                  pathOptions={{
                    color: isSelected ? '#ffffff' : '#10b981',
                    weight: isSelected ? 2.75 : 2,
                    dashArray: isSelected ? undefined : '5 4',
                    fillColor: '#10b981',
                    fillOpacity: isSelected ? 0.24 : 0.13,
                  }}
                  eventHandlers={{ click: handleZoneClick }}
                >
                  {!isTraverseActive && !isCrossSectionActive && (
                    <Tooltip sticky>
                      <span className="font-mono text-[11px]">
                        {zone.rank} · {zone.safePct.toFixed(0)}% Clear · {clearanceLabel}
                      </span>
                    </Tooltip>
                  )}
                </Rectangle>

                {/* Crisp emerald/white target-pad crosshair reticle */}
                <Polyline
                  positions={[
                    [cLat, cLng - halfLng],
                    [cLat, cLng + halfLng],
                  ]}
                  pane="landingZonePane"
                  pathOptions={{
                    color: '#ffffff',
                    weight: isSelected ? 1.75 : 1.25,
                    opacity: 0.9,
                    interactive: false,
                  }}
                />
                <Polyline
                  positions={[
                    [cLat - halfLat, cLng],
                    [cLat + halfLat, cLng],
                  ]}
                  pane="landingZonePane"
                  pathOptions={{
                    color: '#ffffff',
                    weight: isSelected ? 1.75 : 1.25,
                    opacity: 0.9,
                    interactive: false,
                  }}
                />

                <CircleMarker
                  center={zone.leafletCenter}
                  radius={isSelected ? 9.5 : 7.5}
                  pane="landingZonePane"
                  pathOptions={{
                    color: isSelected ? '#ffffff' : '#10b981',
                    weight: 2,
                    fillColor: '#10b981',
                    fillOpacity: isSelected ? 0.35 : 0.2,
                  }}
                  eventHandlers={{ click: handleZoneClick }}
                />
                <CircleMarker
                  center={zone.leafletCenter}
                  radius={isSelected ? 4.5 : 3.5}
                  pane="landingZonePane"
                  pathOptions={{
                    color: '#ffffff',
                    weight: 1.75,
                    fillColor: '#10b981',
                    fillOpacity: 1,
                  }}
                  eventHandlers={{ click: handleZoneClick }}
                />

                {/* Clickable LZ-1 / LZ-2 / LZ-3 Callout Badge */}
                <Marker
                  position={zone.leafletCenter}
                  icon={badgeIcon}
                  pane="landingZonePane"
                  eventHandlers={{ click: handleZoneClick }}
                />
              </span>
            );
          })}
        </Pane>

        {/* Point-to-Point Traverse Planner Pins & Dashed Vermilion Line */}
        <Pane name="traverseOverlayPane" style={{ zIndex: 470 }}>
          {traversePoints.length === 2 && (
            <Polyline
              positions={traversePoints}
              pane="traverseOverlayPane"
              pathOptions={{
                color: '#d83933',
                weight: 2.75,
                dashArray: '6 5',
                opacity: 0.95,
              }}
            />
          )}
          {traversePoints.map((pt, idx) => {
            const tip = resolveInwardTooltipPlacement(pt, imageBounds);
            return (
              <CircleMarker
                key={`traverse_pin_${idx}`}
                center={pt}
                radius={6}
                pane="traverseOverlayPane"
                pathOptions={{
                  color: '#ffffff',
                  weight: 2,
                  fillColor: '#d83933',
                  fillOpacity: 1,
                }}
              >
                <Tooltip
                  permanent
                  direction={tip.direction}
                  offset={tip.offset}
                  className="!bg-[#111317] !text-white !border !border-[#d83933] !rounded-[3px] !px-1.5 !py-0.5 !font-mono !text-[9px] !font-bold !tracking-wider !shadow-md"
                >
                  {idx === 0 ? 'START' : 'WAYPOINT'}
                </Tooltip>
              </CircleMarker>
            );
          })}
        </Pane>

        {/* Traverse Corridor & Waypoints */}
        {traverseSegmentCorridors.map((poly, idx) => (
          <Polygon
            key={`corridor_${idx}`}
            positions={poly}
            pathOptions={{
              color: '#d9905b',
              weight: 1,
              opacity: 0.45,
              fillColor: '#d9905b',
              fillOpacity: 0.12,
              interactive: false,
            }}
          />
        ))}
        {traverseLatLngs.length >= 2 && (
          <Polyline
            positions={traverseLatLngs}
            pathOptions={{
              color: '#d9905b',
              weight: 2.5,
              interactive: false,
            }}
          />
        )}
        {traverseLatLngs.map((pt, idx) => {
          const tip = resolveInwardTooltipPlacement(pt, imageBounds);
          return (
            <CircleMarker
              key={`wp_${idx}`}
              center={pt}
              radius={4.5}
              pathOptions={{
                color: '#0f100e',
                fillColor: '#efece3',
                fillOpacity: 1,
                weight: 2,
                interactive: false,
              }}
            >
              <Tooltip permanent direction={tip.direction} offset={tip.offset}>
                <span className="font-mono text-[10px]">WP-{idx + 1}</span>
              </Tooltip>
            </CircleMarker>
          );
        })}

        {/* Interactive Elevation & Hazard Cross-Section Profiler Overlay (Point A -> Point B) */}
        <Pane name="crossSectionPane" style={{ zIndex: 475 }}>
          {crossSectionPoints.length === 2 && (
            <Polyline
              positions={[crossSectionPoints[0], crossSectionPoints[1]]}
              pane="crossSectionPane"
              pathOptions={{
                color: '#38bdf8',
                weight: 3,
                dashArray: '6 4',
                opacity: 0.96,
                interactive: false,
              }}
            />
          )}
          {crossSectionProfile?.ticks.slice(1, -1).map((tick, idx) => (
            <span key={`xsec_tick_${idx}`}>
              <CircleMarker
                center={tick.position}
                radius={2.5}
                pane="crossSectionPane"
                pathOptions={{
                  color: '#fbbf24',
                  fillColor: '#fbbf24',
                  fillOpacity: 1,
                  weight: 1.25,
                  interactive: false,
                }}
              />
              <Marker
                position={tick.position}
                pane="crossSectionPane"
                icon={buildCrossSectionTickIcon(tick.label, tick.position, imageBounds)}
                interactive={false}
              />
            </span>
          ))}
          {crossSectionPoints.map((pt, idx) => {
            const tip = resolveInwardTooltipPlacement(pt, imageBounds);
            return (
              <CircleMarker
                key={`xsec_pt_${idx}`}
                center={pt}
                radius={6}
                pane="crossSectionPane"
                pathOptions={{
                  color: '#efece3',
                  fillColor: idx === 0 ? '#38bdf8' : '#f59e0b',
                  fillOpacity: 1,
                  weight: 2,
                  interactive: false,
                }}
              >
                <Tooltip
                  permanent
                  direction={tip.direction}
                  offset={tip.offset}
                  className="!bg-[#111317] !text-sky-200 !border !border-sky-400 !rounded-[3px] !px-1.5 !py-0.5 !font-mono !text-[9px] !font-bold !tracking-wider !shadow-md"
                >
                  {idx === 0 ? 'POINT A' : 'POINT B'}
                </Tooltip>
              </CircleMarker>
            );
          })}
        </Pane>
        </MapContainer>
      </div>

      {(isCrossSectionActive || crossSectionPoints.length > 0) && (
        <TerrainCrossSectionPanel
          pointCount={crossSectionPoints.length}
          profile={crossSectionProfile}
          onClear={() => setCrossSectionPoints([])}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[var(--ms-bg-surface)] border-t border-[var(--ms-border-subtle)] text-[11px] font-mono text-[#94a3b8] tabular-nums">
        <span>{cursorReadout}</span>
        <span className="text-[#64748b]">CRS: L.CRS.Simple ({canvasFrame})</span>
      </div>
    </div>
  );
}
