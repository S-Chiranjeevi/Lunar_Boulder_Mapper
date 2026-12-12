import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Maximize2 } from 'lucide-react';
import {
  CircleMarker,
  ImageOverlay,
  MapContainer,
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
  imagePxToLeafletLatLng,
  invertAffine2D,
  leafletLatLngToImagePx,
  pixelBboxToLeafletBounds,
  resolveViewerFrame,
  riskCellToLeafletBounds,
  type LunarAffine2D,
} from './coordinates';
import { hasReliableGsd, resolveFootprintRadiiPx } from './missionTools';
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
  onSelect: (feature: SelectedMapFeature) => void;
  onPlaceProbe: (centerPx: [number, number]) => void;
  onAddTraverseWaypoint: (ptPx: [number, number]) => void;
  onSelectLandingCandidate?: (candidate: LandingCandidate) => void;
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
    const x = centerPx[0] + rx * Math.cos(angle);
    const y = centerPx[1] + ry * Math.sin(angle);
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
}: {
  imageId: string;
  bounds: [[number, number], [number, number]];
  fitNonce: number;
  focusBounds: [[number, number], [number, number]] | null;
}) {
  const map = useMap();
  const lastImageIdRef = useRef<string | null>(null);
  const lastFitNonceRef = useRef<number>(0);

  useEffect(() => {
    if (lastImageIdRef.current !== imageId) {
      lastImageIdRef.current = imageId;
      map.fitBounds(bounds, { padding: [20, 20] });
    }
  }, [map, imageId, bounds]);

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

  return null;
}

function MapInteractionHandler({
  toolMode,
  imageMetadata,
  canvasFrame,
  affine,
  onCursorMove,
  onPlaceProbe,
  onAddTraverseWaypoint,
}: {
  toolMode: MapToolMode;
  imageMetadata: ImageMetadata;
  canvasFrame: 'image_px' | 'lunar_local_m';
  affine: LunarAffine2D | null;
  onCursorMove: (lat: number, lng: number) => void;
  onPlaceProbe: (centerPx: [number, number]) => void;
  onAddTraverseWaypoint: (ptPx: [number, number]) => void;
}) {
  useMapEvents({
    mousemove(e) {
      onCursorMove(e.latlng.lat, e.latlng.lng);
    },
    click(e) {
      if (toolMode === 'probe') {
        onPlaceProbe(
          leafletLatLngToClampedPx(e.latlng.lat, e.latlng.lng, imageMetadata, canvasFrame, affine),
        );
      } else if (toolMode === 'traverse') {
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
    <div className="pointer-events-none absolute bottom-2.5 right-2.5 z-[450] flex flex-col items-end gap-1 rounded bg-[rgba(17,18,16,0.9)] border border-[var(--ms-border-subtle)] px-2.5 py-1.5 font-mono text-[10px] text-[#efece3] tabular-nums">
      <span>{bar.label}</span>
      <div
        className="h-1.5 border-x border-b border-[#efece3]"
        style={{ width: `${bar.widthPx}px` }}
      />
    </div>
  );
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
  onSelect,
  onPlaceProbe,
  onAddTraverseWaypoint,
  onSelectLandingCandidate,
}: LeafletMapCanvasProps) {
  const [cursor, setCursor] = useState<{ lat: number; lng: number } | null>(null);
  const [localFitNonce, setLocalFitNonce] = useState(0);
  const [masterMap, setMasterMap] = useState<L.Map | null>(null);
  const [splitPct, setSplitPct] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const mapStageRef = useRef<HTMLDivElement | null>(null);
  const combinedFitNonce = localFitNonce + fitSignal;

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

  const resultFrame = riskGrid?.coordinate_frame ?? imageMetadata.coordinate_frame;
  const { canvasFrame, affine, imageBounds } = useMemo(
    () => resolveViewerFrame(imageMetadata, resultFrame),
    [imageMetadata, resultFrame],
  );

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
      className={`ms-nac-map h-full w-full flex flex-col relative rounded-[6px] overflow-hidden border border-[var(--ms-border-strong)] bg-[#04070d] ${
        toolMode !== 'select' ? 'ms-map-crosshair' : ''
      }`}
    >
      <div ref={mapStageRef} className="relative flex-1 min-h-[480px] w-full">
        <style>{`
          .ms-nac-map .leaflet-image-layer { filter: ${imageFilterCss}; }
          .ms-map-crosshair .leaflet-container { cursor: crosshair !important; }
        `}</style>

        {/* Fit-to-image button */}
        <button
          type="button"
          onClick={() => setLocalFitNonce((n) => n + 1)}
          className="absolute bottom-2.5 right-2.5 z-[450] inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-[rgba(8,15,27,0.92)] hover:bg-[var(--ms-bg-hover)] text-[#e8eef7] border border-[var(--ms-border-strong)] cursor-pointer"
          title="Fit NAC image to viewport (F)"
        >
          <Maximize2 className="w-3 h-3 text-[var(--ms-accent)]" />
          <span>Fit</span>
        </button>

        {/* Active Mode Indicator */}
        {toolMode !== 'select' && (
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-[450] px-3 py-1 rounded bg-[rgba(8,15,27,0.94)] border border-[var(--ms-accent)]/60 text-[11px] font-mono text-[#e8eef7]">
            {toolMode === 'probe'
              ? 'Click map to position landing footprint probe'
              : 'Click map to drop rover traverse waypoints'}
          </div>
        )}

        {/* Bottom-left Legend */}
        <div className="absolute bottom-2.5 left-2.5 z-[450] flex flex-wrap items-center gap-2.5 px-2.5 py-1 rounded bg-[rgba(8,15,27,0.9)] border border-[var(--ms-border-subtle)] text-[11px] font-mono text-[#94a3b8] pointer-events-none">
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
          <span className="inline-flex items-center gap-1.5 border-l border-[var(--ms-border-subtle)] pl-2.5 text-[#e8eef7]">
            <span className="w-2.5 h-2.5 border border-[#4cc9f0] bg-[#4cc9f0]/15 inline-block" /> boulder
          </span>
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
          preferCanvas
          attributionControl={false}
          className="h-full w-full"
          style={{ background: '#04070d' }}
        >
          <MapInstanceBridge onMapReady={setMasterMap} />
          <MapViewportController
            imageId={imageMetadata.image_id}
            bounds={imageBounds}
            fitNonce={combinedFitNonce}
            focusBounds={focusedDetectionBounds}
          />
        <MapInteractionHandler
          toolMode={toolMode}
          imageMetadata={imageMetadata}
          canvasFrame={canvasFrame}
          affine={affine}
          onCursorMove={(lat, lng) => setCursor({ lat, lng })}
          onPlaceProbe={onPlaceProbe}
          onAddTraverseWaypoint={onAddTraverseWaypoint}
        />
        <DynamicScaleBar imageMetadata={imageMetadata} canvasFrame={canvasFrame} />

        {layers.showImage && (
          <ImageOverlay url={previewUrl} bounds={imageBounds} opacity={layers.imageOpacity} />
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
                click: () => {
                  if (toolMode === 'select') onSelect({ kind: 'risk_cell', cell });
                },
              }}
            >
              {toolMode === 'select' && (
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
                    click: () => {
                      if (toolMode === 'select') onSelect({ kind: 'detection', detection: det });
                    },
                  }}
                >
                  {toolMode === 'select' && (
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
                      click: () => {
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
                    click: () => {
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
                    click: () => {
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
        {traverseLatLngs.map((pt, idx) => (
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
            <Tooltip permanent direction="top" offset={[0, -6]}>
              <span className="font-mono text-[10px]">WP-{idx + 1}</span>
            </Tooltip>
          </CircleMarker>
        ))}
        </MapContainer>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[var(--ms-bg-surface)] border-t border-[var(--ms-border-subtle)] text-[11px] font-mono text-[#94a3b8] tabular-nums">
        <span>{cursorReadout}</span>
        <span className="text-[#64748b]">CRS: L.CRS.Simple ({canvasFrame})</span>
      </div>
    </div>
  );
}
