import { useEffect, useMemo, useRef, useState } from 'react';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { ImageMetadata, RiskClass, RiskGrid } from '../../app/types/contracts';
import type { DetectionWithGeo, ElevationGridData } from './types';

interface TerrainContext3DProps {
  imageMetadata: ImageMetadata;
  previewUrl?: string;
  detections: DetectionWithGeo[];
  riskGrid?: RiskGrid | null;
  elevationData?: ElevationGridData | null;
}

type CameraPreset = 'oblique' | 'top' | 'grazing';

const RISK_HEX: Record<RiskClass, string> = {
  safe: '#5bb58b',
  caution: '#dda84d',
  unsafe: '#dc685c',
  uncertain: '#a48ec7',
};

function useOptionalTexture(url?: string): THREE.Texture | null {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    if (!url) {
      setTexture(null);
      return;
    }
    let disposed = false;
    let activeTexture: THREE.Texture | null = null;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      url,
      (loaded) => {
        if (disposed) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.anisotropy = 4;
        activeTexture = loaded;
        setTexture(loaded);
      },
      undefined,
      () => {
        if (!disposed) setTexture(null);
      },
    );
    return () => {
      disposed = true;
      if (activeTexture) {
        activeTexture.dispose();
      }
    };
  }, [url]);

  return texture;
}

interface NormalizedHeightGrid {
  width: number;
  height: number;
  /** Normalized heights in [0, 1] */
  values: Float32Array;
}

function buildLuminanceHeightGrid(
  image: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  targetLongSide = 128,
): NormalizedHeightGrid | null {
  const srcW = 'naturalWidth' in image ? image.naturalWidth : image.width;
  const srcH = 'naturalHeight' in image ? image.naturalHeight : image.height;
  if (!srcW || !srcH) return null;

  const scale = targetLongSide / Math.max(srcW, srcH);
  const w = Math.max(16, Math.min(targetLongSide, Math.round(srcW * scale)));
  const h = Math.max(16, Math.min(targetLongSide, Math.round(srcH * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  try {
    ctx.drawImage(image, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    let raw = new Float32Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      const idx = i * 4;
      raw[i] = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
    }

    // Two light 3x3 smoothing passes reduce single-pixel sensor noise while keeping craters/ridges crisp.
    for (let pass = 0; pass < 2; pass += 1) {
      const next = new Float32Array(w * h);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          let sum = 0;
          let count = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              sum += raw[ny * w + nx];
              count += 1;
            }
          }
          next[y * w + x] = sum / count;
        }
      }
      raw = next;
    }

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < raw.length; i += 1) {
      if (raw[i] < minVal) minVal = raw[i];
      if (raw[i] > maxVal) maxVal = raw[i];
    }
    const span = maxVal - minVal;
    const normalized = new Float32Array(w * h);
    if (span > 1e-5) {
      for (let i = 0; i < raw.length; i += 1) {
        normalized[i] = (raw[i] - minVal) / span;
      }
    }
    return { width: w, height: h, values: normalized };
  } catch {
    // Canvas may be tainted if image was loaded without CORS headers.
    return null;
  }
}

function buildDemNormalizedGrid(
  elevationData: ElevationGridData,
): { grid: NormalizedHeightGrid; rangeM: number } {
  const { width, height, heights_m } = elevationData;
  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < heights_m.length; i += 1) {
    if (heights_m[i] < minH) minH = heights_m[i];
    if (heights_m[i] > maxH) maxH = heights_m[i];
  }
  const rangeM = Math.max(0, maxH - minH);
  const values = new Float32Array(width * height);
  if (rangeM > 1e-5) {
    for (let i = 0; i < values.length && i < heights_m.length; i += 1) {
      values[i] = (heights_m[i] - minH) / rangeM;
    }
  }
  return { grid: { width, height, values }, rangeM };
}

function sampleHeightAt(
  grid: NormalizedHeightGrid | null,
  u: number,
  v: number,
  heightScale: number,
): number {
  if (!grid || heightScale <= 0) return 0;
  const cx = Math.max(0, Math.min(1, u)) * (grid.width - 1);
  const cy = Math.max(0, Math.min(1, v)) * (grid.height - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(grid.width - 1, x0 + 1);
  const y1 = Math.min(grid.height - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;

  const h00 = grid.values[y0 * grid.width + x0];
  const h10 = grid.values[y0 * grid.width + x1];
  const h01 = grid.values[y1 * grid.width + x0];
  const h11 = grid.values[y1 * grid.width + x1];

  const h0 = h00 * (1 - tx) + h10 * tx;
  const h1 = h01 * (1 - tx) + h11 * tx;
  return (h0 * (1 - ty) + h1 * ty) * heightScale;
}

function TerrainSurfaceMesh({
  heightGrid,
  heightScale,
  widthM,
  heightM,
  texture,
  wireframe,
}: {
  heightGrid: NormalizedHeightGrid | null;
  heightScale: number;
  widthM: number;
  heightM: number;
  texture: THREE.Texture | null;
  wireframe: boolean;
}) {
  const geometry = useMemo(() => {
    const segX = heightGrid ? Math.max(1, heightGrid.width - 1) : 1;
    const segY = heightGrid ? Math.max(1, heightGrid.height - 1) : 1;
    const geom = new THREE.PlaneGeometry(widthM, heightM, segX, segY);
    geom.rotateX(-Math.PI / 2);

    if (heightGrid && heightScale > 0) {
      const pos = geom.attributes.position;
      for (let i = 0; i < pos.count && i < heightGrid.values.length; i += 1) {
        pos.setY(i, heightGrid.values[i] * heightScale);
      }
      pos.needsUpdate = true;
      geom.computeVertexNormals();
    }
    return geom;
  }, [heightGrid, heightScale, widthM, heightM]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <mesh geometry={geometry} receiveShadow castShadow>
      <meshStandardMaterial
        color={texture ? '#ffffff' : '#6e6b62'}
        map={texture ?? undefined}
        roughness={0.88}
        metalness={0.04}
        wireframe={wireframe}
      />
    </mesh>
  );
}

function CameraPresetController({
  preset,
  nonce,
}: {
  preset: CameraPreset;
  nonce: number;
}) {
  const { camera } = useThree();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);

  useEffect(() => {
    if (preset === 'top') {
      camera.position.set(0, 26, 0.01);
    } else if (preset === 'grazing') {
      camera.position.set(14, 5.5, 16);
    } else {
      camera.position.set(0, 18, 18);
    }
    camera.lookAt(0, 0, 0);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  }, [camera, preset, nonce]);

  return <OrbitControls ref={controlsRef} enableDamping />;
}

function SurfaceDimensions({
  width,
  height,
  widthLabel,
  heightLabel,
}: {
  width: number;
  height: number;
  widthLabel: string;
  heightLabel: string;
}) {
  const halfW = width / 2;
  const halfH = height / 2;
  const dimensionY = 0.08;
  const dimensionOffset = 0.9;

  return (
    <>
      <Line
        points={[
          [-halfW, dimensionY, halfH + dimensionOffset],
          [halfW, dimensionY, halfH + dimensionOffset],
        ]}
        color="#d9905b"
        lineWidth={1.5}
      />
      <Line
        points={[
          [-halfW, dimensionY, halfH + dimensionOffset - 0.2],
          [-halfW, dimensionY, halfH + dimensionOffset + 0.2],
        ]}
        color="#d9905b"
        lineWidth={1.5}
      />
      <Line
        points={[
          [halfW, dimensionY, halfH + dimensionOffset - 0.2],
          [halfW, dimensionY, halfH + dimensionOffset + 0.2],
        ]}
        color="#d9905b"
        lineWidth={1.5}
      />
      <Html position={[0, dimensionY + 0.08, halfH + dimensionOffset]} center>
        <span className="whitespace-nowrap rounded border border-[var(--ms-border-strong)] bg-[#111210]/95 px-2 py-0.5 font-mono text-[11px] text-[#efece3] tabular-nums">
          W · {widthLabel}
        </span>
      </Html>

      <Line
        points={[
          [halfW + dimensionOffset, dimensionY, -halfH],
          [halfW + dimensionOffset, dimensionY, halfH],
        ]}
        color="#d9905b"
        lineWidth={1.5}
      />
      <Line
        points={[
          [halfW + dimensionOffset - 0.2, dimensionY, -halfH],
          [halfW + dimensionOffset + 0.2, dimensionY, -halfH],
        ]}
        color="#d9905b"
        lineWidth={1.5}
      />
      <Line
        points={[
          [halfW + dimensionOffset - 0.2, dimensionY, halfH],
          [halfW + dimensionOffset + 0.2, dimensionY, halfH],
        ]}
        color="#d9905b"
        lineWidth={1.5}
      />
      <Html position={[halfW + dimensionOffset, dimensionY + 0.08, 0]} center>
        <span className="whitespace-nowrap rounded border border-[var(--ms-border-strong)] bg-[#111210]/95 px-2 py-0.5 font-mono text-[11px] text-[#efece3] tabular-nums">
          H · {heightLabel}
        </span>
      </Html>
    </>
  );
}

/**
 * 3D surface viewer. Uses real DEM elevation data when supplied; otherwise
 * derives a smoothed relative 3D relief mesh from the NAC image luminance so
 * topography can be inspected in 3D while clearly noting it is uncalibrated.
 */
export function TerrainContext3D({
  imageMetadata,
  previewUrl,
  detections,
  riskGrid,
  elevationData,
}: TerrainContext3DProps) {
  const [preset, setPreset] = useState<CameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState(0);
  const [reliefScale, setReliefScale] = useState(1.8);
  const [wireframe, setWireframe] = useState(false);
  const surfaceTexture = useOptionalTexture(previewUrl);

  const hasRealDem =
    Boolean(elevationData) &&
    elevationData!.width > 1 &&
    elevationData!.height > 1 &&
    elevationData!.heights_m.length === elevationData!.width * elevationData!.height;

  const demInfo = useMemo(() => {
    if (!hasRealDem || !elevationData) return null;
    return buildDemNormalizedGrid(elevationData);
  }, [hasRealDem, elevationData]);

  const luminanceGrid = useMemo(() => {
    if (hasRealDem || !surfaceTexture?.image) return null;
    return buildLuminanceHeightGrid(surfaceTexture.image, 128);
  }, [hasRealDem, surfaceTexture]);

  const activeHeightGrid = demInfo?.grid ?? luminanceGrid;

  const hasKnownScale =
    imageMetadata.gsd_x_m_per_px !== null &&
    imageMetadata.gsd_x_m_per_px > 0 &&
    imageMetadata.gsd_y_m_per_px !== null &&
    imageMetadata.gsd_y_m_per_px > 0;
  const widthM =
    imageMetadata.gsd_x_m_per_px !== null && imageMetadata.gsd_x_m_per_px > 0
      ? imageMetadata.width_px * imageMetadata.gsd_x_m_per_px
      : null;
  const heightM =
    imageMetadata.gsd_y_m_per_px !== null && imageMetadata.gsd_y_m_per_px > 0
      ? imageMetadata.height_px * imageMetadata.gsd_y_m_per_px
      : null;
  const planeW = 20;
  const planeH =
    planeW *
    (hasKnownScale
      ? (heightM ?? imageMetadata.height_px) / Math.max(1, widthM ?? imageMetadata.width_px)
      : imageMetadata.height_px / Math.max(1, imageMetadata.width_px));
  const widthLabel =
    widthM !== null ? `${widthM.toLocaleString()} m` : `${imageMetadata.width_px.toLocaleString()} px`;
  const heightLabel =
    heightM !== null ? `${heightM.toLocaleString()} m` : `${imageMetadata.height_px.toLocaleString()} px`;

  const effectiveHeightScale = useMemo(() => {
    if (!activeHeightGrid) return 0;
    if (demInfo && widthM && widthM > 0) {
      return (demInfo.rangeM / widthM) * planeW * reliefScale;
    }
    return reliefScale;
  }, [activeHeightGrid, demInfo, widthM, planeW, reliefScale]);

  const riskMarkers = useMemo(() => {
    if (!riskGrid || !hasKnownScale || riskGrid.cells.length > 400) return [];
    const gx = imageMetadata.gsd_x_m_per_px!;
    const gy = imageMetadata.gsd_y_m_per_px!;
    const totalW = imageMetadata.width_px * gx;
    const totalH = imageMetadata.height_px * gy;
    if (riskGrid.coordinate_frame !== 'image_px') return [];
    const cellW = (riskGrid.cell_size_m / totalW) * planeW;
    const cellH = (riskGrid.cell_size_m / totalH) * planeH;
    return riskGrid.cells.map((c) => {
      const u = c.x / imageMetadata.width_px;
      const v = c.y / imageMetadata.height_px;
      const cx = (u - 0.5) * planeW;
      const cz = (v - 0.5) * planeH;
      const cy = sampleHeightAt(activeHeightGrid, u, v, effectiveHeightScale) + 0.02;
      return {
        id: c.cell_id,
        x: cx,
        y: cy,
        z: cz,
        w: cellW * 0.94,
        h: cellH * 0.94,
        color: RISK_HEX[c.class],
      };
    });
  }, [riskGrid, hasKnownScale, imageMetadata, planeW, planeH, activeHeightGrid, effectiveHeightScale]);

  return (
    <div className="flex flex-col gap-2">
      <div className="px-3 py-2 rounded border border-[#dda84d]/30 bg-[#211b10] text-[11px] text-[#ecd3a1]">
        {hasRealDem ? (
          <span>
            <strong>DEM Terrain ({elevationData!.source}, {elevationData!.units}):</strong>{' '}
            Real elevation mesh with draped detections; boulder heights are not inferred.
          </span>
        ) : activeHeightGrid ? (
          <span>
            <strong>3D Surface Relief (from image luminance — not a calibrated DEM):</strong>{' '}
            Relative topography derived from NAC shading. Adjust Relief to inspect craters and ridges.
          </span>
        ) : (
          <span>
            <strong>Flat Reference Plane:</strong> Loading image texture or unable to sample pixels
            due to CORS; showing flat schematic.
          </span>
        )}
      </div>

      <div className="relative h-[520px] xl:h-[calc(100vh-265px)] min-h-[460px] rounded-[6px] overflow-hidden border border-[var(--ms-border-strong)] bg-[#0a0b09]">
        {/* Relief & Wireframe Controls */}
        <div className="absolute top-2.5 left-2.5 z-10 flex flex-wrap items-center gap-2 rounded border border-[var(--ms-border-strong)] bg-[rgba(17,18,16,0.92)] px-2.5 py-1 text-[11px] font-mono text-[#a8a498]">
          <label className="flex items-center gap-2">
            <span>Relief</span>
            <input
              type="range"
              min={0}
              max={4}
              step={0.1}
              value={reliefScale}
              onChange={(e) => setReliefScale(Number(e.target.value))}
              className="w-20 accent-[#d9905b] cursor-pointer"
              aria-label="3D relief height scale"
            />
            <span className="w-8 text-right text-[#efece3] tabular-nums">
              {reliefScale.toFixed(1)}×
            </span>
          </label>
          <button
            type="button"
            onClick={() => setWireframe((prev) => !prev)}
            className={`px-2 py-0.5 rounded-[3px] border cursor-pointer transition-colors ${
              wireframe
                ? 'bg-[var(--ms-bg-elevated)] border-[var(--ms-accent)] text-[#efece3]'
                : 'border-[var(--ms-border-subtle)] text-[#a8a498] hover:text-[#efece3]'
            }`}
          >
            Wireframe
          </button>
        </div>

        {/* Camera Preset Switcher */}
        <div className="absolute top-2.5 right-2.5 z-10 inline-flex rounded border border-[var(--ms-border-strong)] bg-[rgba(17,18,16,0.92)] p-0.5 text-[11px]">
          {(
            [
              { id: 'top', label: 'Top' },
              { id: 'oblique', label: '45°' },
              { id: 'grazing', label: 'Grazing' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPreset(item.id);
                setPresetNonce((n) => n + 1);
              }}
              className={`px-2 py-1 rounded-[3px] font-mono cursor-pointer transition-colors ${
                preset === item.id
                  ? 'bg-[var(--ms-bg-elevated)] text-[#efece3]'
                  : 'text-[#a8a498] hover:text-[#efece3]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <Canvas camera={{ position: [0, 18, 18], fov: 45 }}>
          <ambientLight intensity={surfaceTexture ? 0.45 : 0.4} />
          <directionalLight position={[14, 16, 10]} intensity={1.35} />
          <directionalLight position={[-12, 8, -10]} intensity={0.35} />

          <TerrainSurfaceMesh
            heightGrid={activeHeightGrid}
            heightScale={effectiveHeightScale}
            widthM={planeW}
            heightM={planeH}
            texture={surfaceTexture}
            wireframe={wireframe}
          />

          <SurfaceDimensions
            width={planeW}
            height={planeH}
            widthLabel={widthLabel}
            heightLabel={heightLabel}
          />
          <gridHelper args={[Math.max(planeW, planeH), 20, '#3a3b34', '#1d1e1a']} />

          {riskMarkers.map((cell) => (
            <mesh
              key={cell.id}
              position={[cell.x, cell.y, cell.z]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <planeGeometry args={[cell.w, cell.h]} />
              <meshBasicMaterial color={cell.color} transparent opacity={0.22} />
            </mesh>
          ))}

          {detections.map((det) => {
            const u = (det.bbox_px[0] + det.bbox_px[2]) / 2 / imageMetadata.width_px;
            const v = (det.bbox_px[1] + det.bbox_px[3]) / 2 / imageMetadata.height_px;
            const cx = (u - 0.5) * planeW;
            const cz = (v - 0.5) * planeH;
            const cy = sampleHeightAt(activeHeightGrid, u, v, effectiveHeightScale);
            const radius = Math.max(
              0.12,
              ((det.bbox_px[2] - det.bbox_px[0]) / imageMetadata.width_px) * planeW * 0.5,
            );
            const markerColor = det.position.uncertain ? '#a48ec7' : '#4cc9f0';
            return (
              <group key={det.detection_id}>
                <mesh position={[cx, cy + 0.04, cz]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[radius * 0.65, radius, 24]} />
                  <meshBasicMaterial color={markerColor} side={THREE.DoubleSide} />
                </mesh>
                <Line
                  points={[
                    [cx, cy + 0.04, cz],
                    [cx, cy + 0.35, cz],
                  ]}
                  color={markerColor}
                  lineWidth={1.2}
                />
              </group>
            );
          })}

          <CameraPresetController preset={preset} nonce={presetNonce} />
        </Canvas>
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 rounded border border-[var(--ms-border-subtle)] bg-[rgba(17,18,16,0.92)] px-2.5 py-1.5 text-[10px] font-mono text-[#a8a498] tabular-nums">
          <div>W · {widthLabel}</div>
          <div className="mt-0.5">H · {heightLabel}</div>
          {!hasKnownScale && (
            <div className="mt-1 max-w-60 text-[#e3b35c]">
              GSD unknown; extent shown in pixels only.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
