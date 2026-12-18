import React, { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { azimuthLabel, computeAzimuth } from '../utils/studioEngine';
import { MagneticButton } from './MotionPrimitives';

function CameraNode3D({ angle, isActive, isHostCam, onSelect }) {
  const meshRef = useRef();
  const x3d = ((angle.x ?? 50) - 50) / 14;
  const z3d = ((angle.y ?? 85) - 50) / 14;

  const coneRot = useMemo(() => {
    const dir = new THREE.Vector3(-x3d, 0, -z3d).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    return new THREE.Euler().setFromQuaternion(quat);
  }, [x3d, z3d]);

  useFrame((state) => {
    if (meshRef.current && isActive) {
      meshRef.current.position.y = Math.sin(state.clock.elapsedTime * 3) * 0.08;
    }
  });

  const color = isActive ? '#ec4899' : isHostCam ? '#10b981' : '#60a5fa';

  return (
    <group position={[x3d, 0.45, z3d]}>
      <mesh
        ref={meshRef}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(angle.id);
        }}
      >
        <sphereGeometry args={[isActive ? 0.32 : 0.24, 20, 20]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={isActive ? 1.6 : 0.75} />
      </mesh>

      {/* Halo ring on active/host camera */}
      {(isActive || isHostCam) && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]}>
          <ringGeometry args={[0.34, 0.44, 24]} />
          <meshBasicMaterial color={color} transparent opacity={0.85} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Frustum beam toward center stage */}
      <mesh position={[-x3d * 0.32, 0, -z3d * 0.32]} rotation={coneRot}>
        <coneGeometry args={[0.42, 1.35, 16, 1, true]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={isActive ? 0.28 : 0.12}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function StageScene3D({ angles, activeAngleId, hostAngleId, onSelect }) {
  return (
    <>
      <ambientLight intensity={0.6} />
      <pointLight position={[0, 4, 0]} intensity={18} color="#818cf8" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <ringGeometry args={[0.9, 1.0, 48]} />
        <meshBasicMaterial color="#6366f1" transparent opacity={0.45} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.05, 0]}>
        <cylinderGeometry args={[0.85, 0.92, 0.1, 36]} />
        <meshStandardMaterial color="#1e1b4b" emissive="#312e81" emissiveIntensity={0.45} metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <ringGeometry args={[2.8, 2.86, 64]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.22} side={THREE.DoubleSide} />
      </mesh>

      {angles.map((a) => (
        <CameraNode3D
          key={a.id}
          angle={a}
          isActive={a.id === activeAngleId}
          isHostCam={a.id === hostAngleId}
          onSelect={onSelect}
        />
      ))}

      <OrbitControls enablePan={false} enableZoom={false} minPolarAngle={0.4} maxPolarAngle={1.35} />
    </>
  );
}

export default function StageOrbital3D({
  angles,
  activeAngleId,
  hostAngleId,
  reducedMotion,
  onSelectAngle,
  onMoveAngle,
  onCompassJump,
}) {
  const [stageView, setStageView] = useState('pins'); // 'pins' | '3d'
  const floorRef = useRef(null);

  const active = angles.find((a) => a.id === activeAngleId);
  const hostA = angles.find((a) => a.id === hostAngleId);
  const deltaLabel =
    active && hostA && active.id !== hostA.id
      ? `You: ${azimuthLabel(active.azimuth)} · Host: ${azimuthLabel(hostA.azimuth)}`
      : active
      ? `Active: ${azimuthLabel(active.azimuth)} (${active.azimuth ?? 180}°)`
      : 'Drag pins';

  const handlePinPointerDown = (e, angle) => {
    e.preventDefault();
    const pin = e.currentTarget;
    pin.setPointerCapture(e.pointerId);
    const rect = floorRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    let dragged = false;

    const move = (mv) => {
      if (Math.hypot(mv.clientX - startX, mv.clientY - startY) > 4) dragged = true;
      const nx = Math.max(6, Math.min(94, ((mv.clientX - rect.left) / rect.width) * 100));
      const ny = Math.max(6, Math.min(94, ((mv.clientY - rect.top) / rect.height) * 100));
      pin.style.left = nx + '%';
      pin.style.top = ny + '%';
    };

    const up = (upEv) => {
      pin.removeEventListener('pointermove', move);
      pin.removeEventListener('pointerup', up);
      if (dragged) {
        const nx = Math.max(6, Math.min(94, ((upEv.clientX - rect.left) / rect.width) * 100));
        const ny = Math.max(6, Math.min(94, ((upEv.clientY - rect.top) / rect.height) * 100));
        onMoveAngle(angle.id, nx, ny);
      } else {
        onSelectAngle(angle.id);
      }
    };

    pin.addEventListener('pointermove', move);
    pin.addEventListener('pointerup', up);
  };

  return (
    <div id="spatialPanel" className="glass-panel rounded-2xl p-3.5 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-200 m-0">3D Stage &amp; Compass</h3>
          <span id="radarDeltaLabel" className="text-[11px] text-slate-400 font-mono">
            {deltaLabel}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setStageView('pins')}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
              stageView === 'pins'
                ? 'bg-pink-500/25 border-pink-400/70 text-white'
                : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            Pins
          </button>
          <button
            type="button"
            onClick={() => setStageView('3d')}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
              stageView === '3d'
                ? 'bg-indigo-500/30 border-indigo-400/70 text-white'
                : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            Orbit 3D
          </button>
        </div>
      </div>

      {stageView === '3d' ? (
        <div className="w-full aspect-[4/3] rounded-xl overflow-hidden border border-white/15 bg-indigo-950/20 backdrop-blur-sm">
          <Canvas camera={{ position: [0, 4.6, 5.8], fov: 44 }} dpr={[1, 1.5]} gl={{ alpha: true }}>
            <StageScene3D
              angles={angles}
              activeAngleId={activeAngleId}
              hostAngleId={hostAngleId}
              onSelect={onSelectAngle}
            />
          </Canvas>
        </div>
      ) : (
        <div className="stage-floor-perspective">
          <div ref={floorRef} id="stageFloorplan" className="stage-floorplan" aria-label="Interactive 2D/3D camera floorplan">
            <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full border border-dashed border-white/30 grid place-items-center font-mono text-[10px] tracking-widest text-slate-300">
              STAGE
            </div>

            <svg id="frustumLayer" className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
              {angles.map((a) => {
                const x = typeof a.x === 'number' ? a.x : 50;
                const y = typeof a.y === 'number' ? a.y : 85;
                const dx = 50 - x;
                const dy = 50 - y;
                const len = Math.hypot(dx, dy) || 1;
                const ux = dx / len;
                const uy = dy / len;
                const px = -uy;
                const py = ux;
                const coneLen = Math.min(34, len * 0.72);
                const spread = 12;
                const t1x = (x + ux * coneLen + px * spread).toFixed(1);
                const t1y = (y + uy * coneLen + py * spread).toFixed(1);
                const t2x = (x + ux * coneLen - px * spread).toFixed(1);
                const t2y = (y + uy * coneLen - py * spread).toFixed(1);
                const isActive = a.id === activeAngleId;
                return (
                  <polygon
                    key={a.id}
                    points={`${x},${y} ${t1x},${t1y} ${t2x},${t2y}`}
                    fill={isActive ? 'rgba(236, 72, 153, 0.28)' : 'rgba(59, 130, 246, 0.14)'}
                    stroke={isActive ? 'rgba(236, 72, 153, 0.75)' : 'rgba(148, 163, 184, 0.25)'}
                    strokeWidth="0.7"
                  />
                );
              })}
            </svg>

            <div id="stagePins" className="absolute inset-0">
              {angles.map((a, i) => {
                const x = typeof a.x === 'number' ? a.x : 50;
                const y = typeof a.y === 'number' ? a.y : 85;
                const isActive = a.id === activeAngleId;
                const isHostCam = a.id === hostAngleId;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onPointerDown={(e) => handlePinPointerDown(e, a)}
                    style={{ left: `${x}%`, top: `${y}%` }}
                    title={`${a.name} (${azimuthLabel(a.azimuth)} · ${a.azimuth ?? computeAzimuth(x, y)}°)`}
                    aria-label={`Camera ${i + 1}: ${a.name}`}
                    className={`stage-pin absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 border-white/80 font-mono text-[11px] font-bold grid place-items-center cursor-grab active:cursor-grabbing transition-transform ${
                      isActive
                        ? 'bg-gradient-to-b from-pink-400 to-rose-600 text-white scale-115 shadow-[0_0_16px_rgba(236,72,153,0.85)]'
                        : 'bg-gradient-to-b from-blue-400 to-indigo-700 text-white shadow-md'
                    } ${isHostCam ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-slate-950' : ''}`}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Compass direction switcher">
        {[
          { label: 'Front', az: 180 },
          { label: 'Left', az: 270 },
          { label: 'Right', az: 90 },
          { label: 'Behind', az: 0 },
        ].map((c) => (
          <MagneticButton
            key={c.label}
            reducedMotion={reducedMotion}
            data-azimuth={c.az}
            onClick={() => onCompassJump(c.az)}
            className="compass-btn !px-1 !py-1.5 !text-xs"
          >
            {c.label}
          </MagneticButton>
        ))}
      </div>
    </div>
  );
}
