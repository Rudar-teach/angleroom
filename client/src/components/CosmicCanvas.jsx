import React, { Component, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, Sparkles } from '@react-three/drei';
import * as THREE from 'three';

class WebGLErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div
          aria-hidden="true"
          className="fixed inset-0 -z-10 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 20% 20%, rgba(99,102,241,0.22), transparent 50%), radial-gradient(circle at 80% 80%, rgba(236,72,153,0.18), transparent 50%), #04050c',
          }}
        />
      );
    }
    return this.props.children;
  }
}

const STAR_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uMouse;
  uniform float uScroll;
  uniform float uMotion;

  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;

  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vColor = aColor;
    vec3 pos = position;

    // Gentle orbital drift & scroll parallax
    float drift = uTime * 0.045 * uMotion;
    float angle = drift * (0.2 + fract(aPhase) * 0.35);
    float s = sin(angle);
    float c = cos(angle);
    pos.xz = mat2(c, -s, s, c) * pos.xz;
    pos.y += sin(uTime * 0.3 * uMotion + aPhase) * 0.28 * uMotion;

    // Scroll depth warp
    pos.z = mod(pos.z + uScroll * 8.0 + 30.0, 60.0) - 30.0;

    // Subtle cursor parallax
    pos.x += uMouse.x * (0.6 + pos.z * 0.03) * uMotion;
    pos.y += uMouse.y * (0.4 + pos.z * 0.03) * uMotion;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    vTwinkle = 0.55 + 0.45 * sin(uTime * (1.4 + fract(aPhase) * 2.4) * uMotion + aPhase);
    float dist = max(1.0, -mvPosition.z);
    gl_PointSize = aSize * uPixelRatio * (46.0 / dist) * (0.75 + 0.35 * vTwinkle);
  }
`;

const STAR_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Core + subtle cosmic bloom halo
    float core = smoothstep(0.18, 0.0, d);
    float halo = exp(-d * 7.2) * 0.85;
    float alpha = (core + halo) * vTwinkle;
    vec3 finalCol = mix(vColor, vec3(1.0), core * 0.7);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

function AstraStarfield({ count, pointerRef, scrollRef, reducedMotion }) {
  const matRef = useRef();

  const { positions, sizes, phases, colors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const sz = new Float32Array(count);
    const ph = new Float32Array(count);
    const col = new Float32Array(count * 3);

    const palette = [
      new THREE.Color('#f8fafc'), // Starlight white
      new THREE.Color('#a5b4fc'), // Astra indigo
      new THREE.Color('#f472b6'), // Nebula rose
      new THREE.Color('#38bdf8'), // Cosmic cyan
      new THREE.Color('#c084fc'), // Violet prism
    ];

    for (let i = 0; i < count; i++) {
      const r = 6 + Math.random() * 28;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = (Math.random() - 0.5) * 58;

      sz[i] = 0.7 + Math.pow(Math.random(), 2.2) * 3.2;
      ph[i] = Math.random() * Math.PI * 20;

      const c = palette[Math.floor(Math.random() * palette.length)];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    return { positions: pos, sizes: sz, phases: ph, colors: col };
  }, [count]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uMouse: { value: new THREE.Vector2(0, 0) },
      uScroll: { value: 0 },
      uMotion: { value: reducedMotion ? 0 : 1 },
    }),
    []
  );

  useEffect(() => {
    uniforms.uMotion.value = reducedMotion ? 0 : 1;
  }, [reducedMotion, uniforms]);

  useFrame((state) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value = state.clock.elapsedTime;
    matRef.current.uniforms.uMouse.value.lerp(
      new THREE.Vector2(pointerRef.current.x, pointerRef.current.y),
      0.06
    );
    matRef.current.uniforms.uScroll.value = THREE.MathUtils.lerp(
      matRef.current.uniforms.uScroll.value,
      scrollRef.current,
      0.08
    );
  });

  return (
    <points frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={count} array={positions} itemSize={3} />
        <bufferAttribute attach="attributes-aSize" count={count} array={sizes} itemSize={1} />
        <bufferAttribute attach="attributes-aPhase" count={count} array={phases} itemSize={1} />
        <bufferAttribute attach="attributes-aColor" count={count} array={colors} itemSize={3} />
      </bufferGeometry>
      <shaderMaterial
        ref={matRef}
        vertexShader={STAR_VERT}
        fragmentShader={STAR_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

function FloatingCosmicObjects({ pointerRef, reducedMotion }) {
  const groupRef = useRef();
  const lightRef = useRef();

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    if (!reducedMotion) {
      groupRef.current.rotation.y = THREE.MathUtils.lerp(
        groupRef.current.rotation.y,
        pointerRef.current.x * 0.14 + Math.sin(t * 0.15) * 0.06,
        0.04
      );
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        -pointerRef.current.y * 0.1,
        0.04
      );
    }
    if (lightRef.current) {
      lightRef.current.position.x = pointerRef.current.x * 8;
      lightRef.current.position.y = pointerRef.current.y * 6;
    }
  });

  return (
    <group ref={groupRef}>
      <ambientLight intensity={0.4} />
      <pointLight ref={lightRef} position={[2, 2, 6]} intensity={22} color="#ec4899" distance={24} />
      <pointLight position={[-8, -5, -4]} intensity={16} color="#6366f1" distance={28} />
      <pointLight position={[8, 6, -6]} intensity={14} color="#38bdf8" distance={28} />

      <Float speed={1.2} rotationIntensity={0.6} floatIntensity={0.8}>
        <mesh position={[-7.2, 3.6, -7]}>
          <icosahedronGeometry args={[1.15, 0]} />
          <meshPhysicalMaterial
            color="#6366f1"
            emissive="#312e81"
            emissiveIntensity={0.4}
            roughness={0.18}
            metalness={0.7}
            transmission={0.35}
            transparent
            opacity={0.75}
            wireframe
          />
        </mesh>
      </Float>

      <Float speed={1.5} rotationIntensity={0.8} floatIntensity={1.0}>
        <mesh position={[7.4, -3.2, -8]} rotation={[0.6, 0.2, 0.4]}>
          <torusGeometry args={[1.45, 0.045, 16, 64]} />
          <meshStandardMaterial color="#f472b6" emissive="#ec4899" emissiveIntensity={1.2} />
        </mesh>
      </Float>

      <Float speed={0.9} rotationIntensity={0.5} floatIntensity={0.7}>
        <mesh position={[6.8, 4.1, -10]}>
          <octahedronGeometry args={[0.9, 0]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0ea5e9"
            emissiveIntensity={0.85}
            wireframe
            transparent
            opacity={0.65}
          />
        </mesh>
      </Float>
    </group>
  );
}

export default function CosmicCanvas({ starCount = 2200, dustCount = 420, reducedMotion = false, enable3DFloaters = true }) {
  const pointerRef = useRef({ x: 0, y: 0 });
  const scrollRef = useRef(0);

  useEffect(() => {
    const onMove = (e) => {
      pointerRef.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointerRef.current.y = -((e.clientY / window.innerHeight) * 2 - 1);
    };
    const onScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      scrollRef.current = window.scrollY / maxScroll;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <WebGLErrorBoundary>
      <div className="fixed inset-0 -z-10 pointer-events-none" aria-hidden="true">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 18% 15%, rgba(99, 102, 241, 0.22), transparent 48%), radial-gradient(ellipse at 82% 82%, rgba(236, 72, 153, 0.16), transparent 48%), radial-gradient(ellipse at 50% 50%, rgba(14, 165, 233, 0.08), transparent 65%), #04050c',
          }}
        />
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 0, 12], fov: 55 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        >
          <AstraStarfield
            count={starCount}
            pointerRef={pointerRef}
            scrollRef={scrollRef}
            reducedMotion={reducedMotion}
          />
          {!reducedMotion && (
            <Sparkles
              count={dustCount}
              scale={[24, 14, 18]}
              size={2.2}
              speed={0.28}
              opacity={0.45}
              color="#c4b5fd"
            />
          )}
          {enable3DFloaters && (
            <FloatingCosmicObjects pointerRef={pointerRef} reducedMotion={reducedMotion} />
          )}
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}
