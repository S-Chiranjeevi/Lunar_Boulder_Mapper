import { useEffect, useMemo, useRef, useState } from 'react';
import { Html, Line, OrbitControls, Stars } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ImageMetadata } from '../../app/types/contracts';
import type { SampleTileSpec } from './sampleTiles';
import type { DetectionWithGeo, ElevationGridData } from './types';

export type ObservatoryMode = 'orbit' | 'scene';

interface LunarObservatory3DProps {
  mode: ObservatoryMode;
  sampleTiles: SampleTileSpec[];
  activeTargetId: string | null;
  selectedImage: ImageMetadata | null;
  previewUrl: string | null;
  detections: DetectionWithGeo[];
  elevationData?: ElevationGridData | null;
  onSelectSampleTarget: (spec: SampleTileSpec) => void;
  onOpen2DMap: () => void;
}

const MOON_RADIUS = 2.4;

function latLonToVec3(latDeg: number, lonDeg: number, radius: number): THREE.Vector3 {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

function createLunarSurfaceTextures(): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const width = 1024;
  const height = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const actx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bctx = bumpCanvas.getContext('2d')!;

  actx.fillStyle = '#7c828d';
  actx.fillRect(0, 0, width, height);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, width, height);

  // Seeded deterministic pseudo-random generator for lunar maria and craters
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Dark basaltic maria patches
  for (let i = 0; i < 24; i += 1) {
    const cx = rand() * width;
    const cy = 70 + rand() * (height - 140);
    const rx = 35 + rand() * 110;
    const ry = 25 + rand() * 75;
    const grad = actx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, rx);
    grad.addColorStop(0, 'rgba(38, 44, 54, 0.72)');
    grad.addColorStop(0.65, 'rgba(54, 60, 72, 0.42)');
    grad.addColorStop(1, 'rgba(124, 130, 141, 0)');
    actx.save();
    actx.translate(cx, cy);
    actx.scale(1, ry / rx);
    actx.fillStyle = grad;
    actx.beginPath();
    actx.arc(0, 0, rx, 0, Math.PI * 2);
    actx.fill();
    actx.restore();
  }

  // Fine regolith speckle
  for (let i = 0; i < 9000; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const shade = Math.floor(85 + rand() * 90);
    actx.fillStyle = `rgba(${shade}, ${shade}, ${shade + 5}, 0.28)`;
    actx.fillRect(x, y, 1.5, 1.5);
  }

  // Impact craters (albedo + bump relief)
  for (let i = 0; i < 240; i += 1) {
    const cx = rand() * width;
    const cy = rand() * height;
    const r = 2 + Math.pow(rand(), 2.2) * 30;

    const aGrad = actx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
    aGrad.addColorStop(0, 'rgba(36, 40, 48, 0.55)');
    aGrad.addColorStop(0.75, 'rgba(72, 78, 88, 0.35)');
    aGrad.addColorStop(0.92, 'rgba(195, 203, 214, 0.45)');
    aGrad.addColorStop(1, 'rgba(124, 130, 141, 0)');
    actx.fillStyle = aGrad;
    actx.beginPath();
    actx.arc(cx, cy, r, 0, Math.PI * 2);
    actx.fill();

    const bGrad = bctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    bGrad.addColorStop(0, 'rgba(30, 30, 30, 0.8)');
    bGrad.addColorStop(0.78, 'rgba(90, 90, 90, 0.4)');
    bGrad.addColorStop(0.92, 'rgba(235, 235, 235, 0.75)');
    bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bctx.fillStyle = bGrad;
    bctx.beginPath();
    bctx.arc(cx, cy, r, 0, Math.PI * 2);
    bctx.fill();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;

  return { albedo, bump };
}

function buildOrbitRingPoints(radius: number, segments = 128): [number, number, number][] {
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([Math.cos(a) * radius, 0, Math.sin(a) * radius]);
  }
  return pts;
}

function OrbitingLroProbe({ orbitRadius }: { orbitRadius: number }) {
  const probeGroupRef = useRef<THREE.Group>(null);
  const swathRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() * 0.38;
    if (probeGroupRef.current) {
      const x = Math.cos(t) * orbitRadius;
      const z = Math.sin(t) * orbitRadius;
      probeGroupRef.current.position.set(x, 0, z);
      probeGroupRef.current.lookAt(0, 0, 0);
    }
    if (swathRef.current) {
      const mat = swathRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.14 + Math.sin(clock.getElapsedTime() * 3.0) * 0.04;
    }
  });

  return (
    <group ref={probeGroupRef}>
      {/* Spacecraft Bus */}
      <mesh>
        <boxGeometry args={[0.16, 0.14, 0.2]} />
        <meshStandardMaterial color="#e2e8f0" metalness={0.7} roughness={0.3} />
      </mesh>
      {/* Thermal Gold Accent */}
      <mesh position={[0, 0.02, -0.02]}>
        <boxGeometry args={[0.17, 0.08, 0.12]} />
        <meshStandardMaterial color="#f59e0b" metalness={0.8} roughness={0.25} />
      </mesh>
      {/* Twin Solar Array Wings */}
      <mesh position={[-0.28, 0, 0]}>
        <boxGeometry args={[0.36, 0.02, 0.12]} />
        <meshStandardMaterial color="#0284c7" metalness={0.5} roughness={0.2} emissive="#0ea5e9" emissiveIntensity={0.25} />
      </mesh>
      <mesh position={[0.28, 0, 0]}>
        <boxGeometry args={[0.36, 0.02, 0.12]} />
        <meshStandardMaterial color="#0284c7" metalness={0.5} roughness={0.2} emissive="#0ea5e9" emissiveIntensity={0.25} />
      </mesh>
      {/* NAC Optical Telescope Pointing Toward Moon (+Z in lookAt space) */}
      <mesh position={[0, 0, 0.14]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.04, 0.05, 0.12, 16]} />
        <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={0.5} />
      </mesh>
      {/* Translucent NAC Scanning Swath Cone */}
      <mesh ref={swathRef} position={[0, 0, 0.72]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.32, 1.15, 24, 1, true]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

function DriftingBoulderHalo() {
  const groupRef = useRef<THREE.Group>(null);

  const boulders = useMemo(() => {
    let s = 9091;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    return Array.from({ length: 42 }, (_, idx) => {
      const angle = (idx / 42) * Math.PI * 2 + rnd() * 0.25;
      const radius = 4.2 + rnd() * 2.1;
      const y = (rnd() - 0.5) * 0.65;
      const scale: [number, number, number] = [
        0.04 + rnd() * 0.09,
        0.03 + rnd() * 0.07,
        0.04 + rnd() * 0.09,
      ];
      const rot: [number, number, number] = [rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI];
      return {
        id: idx,
        pos: [Math.cos(angle) * radius, y, Math.sin(angle) * radius] as [number, number, number],
        scale,
        rot,
      };
    });
  }, []);

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.035;
    }
  });

  return (
    <group ref={groupRef} rotation={[0.24, 0, -0.16]}>
      {boulders.map((b) => (
        <mesh key={b.id} position={b.pos} rotation={b.rot} scale={b.scale}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.92} metalness={0.08} />
        </mesh>
      ))}
    </group>
  );
}

function OrbitalMoonSystem({
  sampleTiles,
  activeTargetId,
  onSelectSampleTarget,
  onOpen2DMap,
}: {
  sampleTiles: SampleTileSpec[];
  activeTargetId: string | null;
  onSelectSampleTarget: (spec: SampleTileSpec) => void;
  onOpen2DMap: () => void;
}) {
  const moonGroupRef = useRef<THREE.Group>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const textures = useMemo(() => createLunarSurfaceTextures(), []);
  const primaryOrbitPts = useMemo(() => buildOrbitRingPoints(3.45, 140), []);
  const secondaryOrbitPts = useMemo(() => buildOrbitRingPoints(4.15, 140), []);
  const equatorialRingPts = useMemo(() => buildOrbitRingPoints(MOON_RADIUS + 0.12, 128), []);

  useFrame((_, delta) => {
    if (moonGroupRef.current) {
      moonGroupRef.current.rotation.y += delta * 0.045;
    }
  });

  const activeSpec =
    sampleTiles.find((s) => s.id === activeTargetId) ?? sampleTiles[0] ?? null;

  return (
    <group>
      {/* TransitLens-style Glowing Center Hero Label */}
      {activeSpec && (
        <Html position={[0, MOON_RADIUS + 0.85, 0]} center distanceFactor={10}>
          <button
            type="button"
            onClick={onOpen2DMap}
            className="px-4 py-2 rounded-xl bg-slate-950/85 backdrop-blur-md border border-cyan-400/70 shadow-[0_0_24px_rgba(56,189,248,0.38)] text-center cursor-pointer hover:border-cyan-300 transition whitespace-nowrap"
          >
            <div className="font-mono text-sm font-bold tracking-wider text-slate-50">
              {activeSpec.label.toUpperCase()}
            </div>
            <div className="font-mono text-[10px] text-cyan-300 mt-0.5">
              {activeSpec.shortTag} · {activeSpec.gsdMPerPx.toFixed(2)} m/px · LRO NAC
            </div>
          </button>
        </Html>
      )}

      {/* Rotating Moon Globe + Pinned Landing Zones */}
      <group ref={moonGroupRef}>
        <mesh>
          <sphereGeometry args={[MOON_RADIUS, 64, 64]} />
          <meshStandardMaterial
            map={textures.albedo}
            bumpMap={textures.bump}
            bumpScale={0.08}
            roughness={0.92}
            metalness={0.04}
          />
        </mesh>

        {/* Equatorial Telemetry Ring */}
        <Line points={equatorialRingPts} color="#38bdf8" lineWidth={1} transparent opacity={0.22} />

        {/* Lunar Target Pins */}
        {sampleTiles.map((spec) => {
          const pos = latLonToVec3(spec.latDeg, spec.lonDeg, MOON_RADIUS + 0.04);
          const normal = pos.clone().normalize();
          const quat = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            normal,
          );
          const isActive = spec.id === activeTargetId;
          const isHovered = spec.id === hoveredId;

          return (
            <group key={spec.id} position={pos} quaternion={quat}>
              <mesh
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectSampleTarget(spec);
                }}
                onPointerOver={() => setHoveredId(spec.id)}
                onPointerOut={() => setHoveredId(null)}
              >
                <cylinderGeometry args={[0.07, 0.07, 0.03, 20]} />
                <meshBasicMaterial color={isActive ? '#38bdf8' : '#10b981'} />
              </mesh>
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
                <ringGeometry args={[0.11, 0.16, 28]} />
                <meshBasicMaterial
                  color={isActive || isHovered ? '#38bdf8' : '#94a3b8'}
                  transparent
                  opacity={isActive ? 0.95 : 0.55}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <Html position={[0, 0.24, 0]} center distanceFactor={11}>
                <button
                  type="button"
                  onClick={() => onSelectSampleTarget(spec)}
                  className={`px-2 py-0.5 rounded-md font-mono text-[10px] border backdrop-blur-md transition cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-sky-950/90 border-cyan-400 text-cyan-200 shadow-[0_0_14px_rgba(56,189,248,0.5)]'
                      : 'bg-slate-950/80 border-slate-700/80 text-slate-300 hover:border-cyan-400/60'
                  }`}
                >
                  {spec.sourceProductId.replace('_SAMPLE', '')}
                </button>
              </Html>
            </group>
          );
        })}
      </group>

      {/* Primary Inclined LRO Polar Orbit Ring + Spacecraft */}
      <group rotation={[0.28, 0.4, 1.18]}>
        <Line points={primaryOrbitPts} color="#38bdf8" lineWidth={1.6} transparent opacity={0.62} />
        <OrbitingLroProbe orbitRadius={3.45} />
      </group>

      {/* Secondary Outer Reference Ring */}
      <group rotation={[-0.22, -0.5, 0.35]}>
        <Line points={secondaryOrbitPts} color="#64748b" lineWidth={1} transparent opacity={0.28} />
      </group>

      {/* Ambient 3D Lunar Boulder Context Halo */}
      <DriftingBoulderHalo />
    </group>
  );
}

function SceneTerrainPlane({
  imageMetadata,
  previewUrl,
  detections,
  elevationData,
}: {
  imageMetadata: ImageMetadata;
  previewUrl: string | null;
  detections: DetectionWithGeo[];
  elevationData?: ElevationGridData | null;
}) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const scannerRef = useRef<THREE.Mesh>(null);

  useEffect(() => {
    if (!previewUrl) {
      setTexture(null);
      return;
    }
    const loader = new THREE.TextureLoader();
    let cancelled = false;
    loader.load(
      previewUrl,
      (loaded) => {
        if (cancelled) return;
        loaded.colorSpace = THREE.SRGBColorSpace;
        setTexture(loaded);
      },
      undefined,
      () => {
        if (!cancelled) setTexture(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [previewUrl]);

  const scaleX = imageMetadata.gsd_x_m_per_px ?? 1;
  const scaleY = imageMetadata.gsd_y_m_per_px ?? 1;
  const planeW = 8;
  const planeH =
    (8 * (imageMetadata.height_px * scaleY)) / Math.max(1, imageMetadata.width_px * scaleX);

  const hasRealDem =
    Boolean(elevationData) &&
    elevationData!.width > 1 &&
    elevationData!.height > 1 &&
    elevationData!.heights_m.length === elevationData!.width * elevationData!.height;

  const demGeometry = useMemo(() => {
    if (!hasRealDem || !elevationData) return null;
    const geom = new THREE.PlaneGeometry(
      planeW,
      planeH,
      elevationData.width - 1,
      elevationData.height - 1,
    );
    geom.rotateX(-Math.PI / 2);
    const pos = geom.attributes.position;
    const minH = Math.min(...elevationData.heights_m);
    for (let i = 0; i < pos.count && i < elevationData.heights_m.length; i += 1) {
      pos.setY(i, (elevationData.heights_m[i] - minH) * 0.25);
    }
    geom.computeVertexNormals();
    return geom;
  }, [hasRealDem, elevationData, planeW, planeH]);

  useFrame(({ clock }) => {
    if (scannerRef.current) {
      const sweep = Math.sin(clock.getElapsedTime() * 0.9) * (planeH * 0.48);
      scannerRef.current.position.z = sweep;
    }
  });

  return (
    <group>
      {/* Floating Target Header Pill above the Scene */}
      <Html position={[0, 1.5, -planeH * 0.35]} center distanceFactor={11}>
        <div className="px-3.5 py-1.5 rounded-xl bg-slate-950/85 backdrop-blur-md border border-cyan-400/65 shadow-[0_0_20px_rgba(56,189,248,0.32)] text-center whitespace-nowrap">
          <div className="font-mono text-xs font-bold text-slate-100">
            {imageMetadata.source_image_id}
          </div>
          <div className="font-mono text-[10px] text-cyan-300">
            {hasRealDem ? '3D DEM SURFACE' : 'FLAT NAC SCHEMATIC (NO DEM)'} · {imageMetadata.width_px}×
            {imageMetadata.height_px} px
          </div>
        </div>
      </Html>

      {demGeometry ? (
        <mesh geometry={demGeometry}>
          <meshStandardMaterial
            map={texture ?? undefined}
            color={texture ? '#ffffff' : '#475569'}
            roughness={0.9}
          />
        </mesh>
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[planeW, planeH]} />
          <meshStandardMaterial
            map={texture ?? undefined}
            color={texture ? '#ffffff' : '#1e293b'}
            roughness={0.92}
          />
        </mesh>
      )}

      {/* Subtle Orbital Grid Framing the NAC Strip */}
      <gridHelper args={[Math.max(planeW, planeH) * 1.4, 24, '#0ea5e9', '#1e293b']} position={[0, -0.02, 0]} />

      {/* Animated Cyan NAC Scanline */}
      <mesh ref={scannerRef} position={[0, 0.03, 0]}>
        <boxGeometry args={[planeW, 0.012, 0.03]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.75} />
      </mesh>

      {/* 2D Footprint Rings Only — No Invented 3D Boulder Heights */}
      {detections.map((det) => {
        const cx = ((det.bbox_px[0] + det.bbox_px[2]) / 2 / imageMetadata.width_px - 0.5) * planeW;
        const cz = ((det.bbox_px[1] + det.bbox_px[3]) / 2 / imageMetadata.height_px - 0.5) * planeH;
        const radius = Math.max(
          0.06,
          ((det.bbox_px[2] - det.bbox_px[0]) / imageMetadata.width_px) * planeW * 0.5,
        );
        return (
          <mesh key={det.detection_id} position={[cx, 0.02, cz]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[radius * 0.65, radius, 24]} />
            <meshBasicMaterial color={det.position.uncertain ? '#8b5cf6' : '#38bdf8'} />
          </mesh>
        );
      })}
    </group>
  );
}

export function LunarObservatory3D({
  mode,
  sampleTiles,
  activeTargetId,
  selectedImage,
  previewUrl,
  detections,
  elevationData,
  onSelectSampleTarget,
  onOpen2DMap,
}: LunarObservatory3DProps) {
  return (
    <div className="relative h-full w-full bg-[#03060c]">
      <Canvas camera={{ position: [0, 2.2, 8.2], fov: 42 }}>
        <color attach="background" args={['#03060c']} />
        <ambientLight intensity={0.42} />
        <directionalLight position={[8, 5, 6]} intensity={1.85} color="#f8fafc" />
        <pointLight position={[-6, -3, -6]} intensity={0.45} color="#38bdf8" />

        <Stars radius={90} depth={45} count={3200} factor={3.4} saturation={0.1} fade speed={0.35} />

        {mode === 'scene' && selectedImage ? (
          <SceneTerrainPlane
            imageMetadata={selectedImage}
            previewUrl={previewUrl}
            detections={detections}
            elevationData={elevationData}
          />
        ) : (
          <OrbitalMoonSystem
            sampleTiles={sampleTiles}
            activeTargetId={activeTargetId}
            onSelectSampleTarget={onSelectSampleTarget}
            onOpen2DMap={onOpen2DMap}
          />
        )}

        <OrbitControls
          enableDamping
          dampingFactor={0.07}
          minDistance={3.6}
          maxDistance={16}
        />
      </Canvas>

      {/* Honest 3D Context Caption */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-slate-950/75 backdrop-blur-md border border-sky-400/20 font-mono text-[10px] text-slate-400 whitespace-nowrap">
        {mode === 'scene' && selectedImage
          ? '3D NAC CONTEXT (FLAT SCHEMATIC UNLESS REAL DEM ATTACHED · SWITCH TO 2D MAP FOR AUTHORITATIVE DETECTION/RISK OVERLAYS)'
          : '3D LRO ORBITAL CONTEXT · CLICK ANY PIN TO LOCK REGION OR PRESS [M] FOR 2D HAZARD MAP'}
      </div>
    </div>
  );
}
