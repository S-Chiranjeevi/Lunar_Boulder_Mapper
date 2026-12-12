import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, OrbitControls, Stars } from '@react-three/drei';
import * as THREE from 'three';

export interface OrbitalPin {
  id: string;
  label: string;
  subtitle?: string;
  latDeg: number;
  lonDeg: number;
  active?: boolean;
}

interface OrbitalMoonCanvasProps {
  pins: OrbitalPin[];
  activePinId: string | null;
  onSelectPin: (id: string) => void;
}

function latLonToVec3(latDeg: number, lonDeg: number, radius: number): THREE.Vector3 {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function createProceduralMoonTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Base regolith albedo + height
  ctx.fillStyle = '#6f7785';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Subtle mare basins
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 16; i += 1) {
    const cx = rand() * w;
    const cy = 50 + rand() * (h - 100);
    const rx = 50 + rand() * 110;
    const ry = rx * (0.65 + rand() * 0.5);
    const grad = ctx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, rx);
    grad.addColorStop(0, 'rgba(42, 49, 61, 0.52)');
    grad.addColorStop(1, 'rgba(42, 49, 61, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Craters with soft rim highlight + dark interior bowl
  for (let i = 0; i < 130; i += 1) {
    const cx = rand() * w;
    const cy = 24 + rand() * (h - 48);
    const r = 4 + Math.pow(rand(), 2.2) * 44;

    const bowl = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    bowl.addColorStop(0, 'rgba(34, 40, 50, 0.78)');
    bowl.addColorStop(0.76, 'rgba(58, 66, 79, 0.52)');
    bowl.addColorStop(0.92, 'rgba(176, 188, 206, 0.55)');
    bowl.addColorStop(1, 'rgba(176, 188, 206, 0)');
    ctx.fillStyle = bowl;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    const bump = bCtx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    bump.addColorStop(0, 'rgba(20, 20, 20, 0.85)');
    bump.addColorStop(0.84, 'rgba(225, 225, 225, 0.7)');
    bump.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bCtx.fillStyle = bump;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  map.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapS = THREE.RepeatWrapping;
  return { map, bumpMap };
}

function MoonScene({ pins, activePinId, onSelectPin }: OrbitalMoonCanvasProps) {
  const moonGroupRef = useRef<THREE.Group>(null);
  const debrisRef = useRef<THREE.Group>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const { map, bumpMap } = useMemo(() => createProceduralMoonTextures(), []);

  const asteroids = useMemo(() => {
    const list: Array<{ pos: [number, number, number]; scale: number; rot: [number, number, number] }> = [];
    let s = 1337;
    const r = () => {
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
    for (let i = 0; i < 28; i += 1) {
      const ang = r() * Math.PI * 2;
      const dist = 3.2 + r() * 2.5;
      list.push({
        pos: [Math.cos(ang) * dist, (r() - 0.5) * 2.4, Math.sin(ang) * dist],
        scale: 0.035 + r() * 0.075,
        rot: [r() * Math.PI, r() * Math.PI, r() * Math.PI],
      });
    }
    return list;
  }, []);

  useFrame((_, delta) => {
    if (moonGroupRef.current) {
      moonGroupRef.current.rotation.y += delta * 0.03;
    }
    if (debrisRef.current) {
      debrisRef.current.rotation.y += delta * 0.015;
    }
  });

  const radius = 1.65;

  return (
    <>
      <ambientLight intensity={0.42} color="#b8cbe6" />
      <directionalLight position={[5.5, 3.2, 4.5]} intensity={1.75} color="#f8fafc" />
      <directionalLight position={[-4.5, -2.0, -3.5]} intensity={0.35} color="#38bdf8" />
      <Stars radius={90} depth={45} count={2200} factor={3} saturation={0} fade speed={0.4} />

      <group ref={moonGroupRef}>
        <mesh>
          <sphereGeometry args={[radius, 64, 64]} />
          <meshStandardMaterial
            map={map}
            bumpMap={bumpMap}
            bumpScale={0.035}
            roughness={0.88}
            metalness={0.04}
          />
        </mesh>

        {/* Equatorial + Polar Orbital Rings */}
        <mesh rotation={[Math.PI / 2 - 0.18, 0.14, 0]}>
          <ringGeometry args={[2.12, 2.135, 128]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.32} side={THREE.DoubleSide} />
        </mesh>
        <mesh rotation={[0.35, 0.5, 0]}>
          <ringGeometry args={[2.32, 2.33, 128]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.18} side={THREE.DoubleSide} />
        </mesh>

        {/* Interactive Orbital Telemetry Pins */}
        {pins.map((pin) => {
          const pos = latLonToVec3(pin.latDeg, pin.lonDeg, radius + 0.03);
          const isSelected = activePinId === pin.id || pin.active;
          const isHovered = hoveredId === pin.id;
          return (
            <group key={pin.id} position={pos}>
              <mesh>
                <sphereGeometry args={[isSelected ? 0.042 : 0.03, 16, 16]} />
                <meshBasicMaterial color={isSelected ? '#38bdf8' : '#94a3b8'} />
              </mesh>
              <Html center zIndexRange={[20, 0]}>
                <button
                  type="button"
                  onClick={() => onSelectPin(pin.id)}
                  onMouseEnter={() => setHoveredId(pin.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className={`px-2.5 py-1 lg:px-2 lg:py-0.5 rounded font-mono text-xs lg:text-[10px] tracking-wide whitespace-nowrap border transition-all cursor-pointer select-none ${
                    isSelected
                      ? 'bg-[#0b273b]/95 text-[#e0f4ff] border-[#38bdf8] shadow-[0_0_12px_rgba(56,189,248,0.45)]'
                      : isHovered
                        ? 'bg-[#0b1729]/95 text-[#e8eef7] border-[#38bdf8]/60'
                        : 'bg-[#070d18]/88 text-[#cbd5e1] border-slate-500/40'
                  }`}
                >
                  {pin.label}
                </button>
              </Html>
            </group>
          );
        })}
      </group>

      {/* Drifting Asteroid Belt */}
      <group ref={debrisRef}>
        {asteroids.map((a, idx) => (
          <mesh key={idx} position={a.pos} rotation={a.rot} scale={a.scale}>
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color="#6b7280" roughness={0.92} metalness={0.08} />
          </mesh>
        ))}
      </group>

      <OrbitControls
        enablePan
        enableZoom
        enableRotate
        minDistance={2.4}
        maxDistance={7.5}
        dampingFactor={0.06}
        enableDamping
      />
    </>
  );
}

export function OrbitalMoonCanvas(props: OrbitalMoonCanvasProps) {
  return (
    <div className="relative w-full h-full bg-[#03060c]">
      <Canvas camera={{ position: [0.3, 0.45, 4.35], fov: 42 }} dpr={[1, 2]}>
        <color attach="background" args={['#03060c']} />
        <MoonScene {...props} />
      </Canvas>
    </div>
  );
}
