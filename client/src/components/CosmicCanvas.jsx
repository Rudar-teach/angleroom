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
      return null;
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
  uniform float uSpeed;
  uniform float uParallax;
  uniform float uSizeScale;

  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;

  varying vec3 vColor;
  varying float vTwinkle;
  varying float vIsHero;

  void main() {
    vColor = aColor;
    vIsHero = step(2.6, aSize);
    vec3 pos = position;

    // Gentle orbital cosmic drift
    float drift = uTime * uSpeed * uMotion;
    float angle = drift * (0.35 + fract(aPhase) * 0.45);
    float s = sin(angle);
    float c = cos(angle);
    pos.xz = mat2(c, -s, s, c) * pos.xz;
    pos.y += sin(uTime * (0.25 + uSpeed) * uMotion + aPhase) * 0.35 * uMotion;

    // Continuous scroll depth travel
    pos.z = mod(pos.z + uScroll * 10.0 + 32.0, 64.0) - 32.0;

    // Depth-weighted mouse parallax
    float depthFactor = (34.0 + pos.z) * 0.04;
    pos.x += uMouse.x * uParallax * depthFactor * uMotion;
    pos.y += uMouse.y * uParallax * depthFactor * uMotion;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    vTwinkle = 0.58 + 0.42 * sin(uTime * (1.2 + fract(aPhase) * 2.8) * uMotion + aPhase);
    float dist = max(2.5, -mvPosition.z);
    gl_PointSize = clamp(aSize * uSizeScale * uPixelRatio * (52.0 / dist) * (0.8 + 0.3 * vTwinkle), 1.4, 28.0);
  }
`;

const STAR_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vTwinkle;
  varying float vIsHero;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Bright pinpoint core + soft exponential cosmic bloom
    float core = smoothstep(0.16, 0.0, d);
    float halo = exp(-d * 6.2) * 0.72;

    // Subtle 4-point Astra starlight flare on larger foreground stars
    float crossX = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 6.5);
    float crossY = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 6.5);
    float flare = (crossX + crossY) * 0.48 * vIsHero;

    float alpha = clamp((core + halo + flare) * vTwinkle, 0.0, 1.0);
    vec3 finalCol = mix(vColor, vec3(1.0), clamp(core * 0.85 + flare * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

function StarLayer({
  count,
  minRadius,
  maxRadius,
  minSize,
  maxSize,
  speed,
  parallax,
  sizeScale,
  pointerRef,
  scrollRef,
  reducedMotion,
}) {
  const matRef = useRef();

  const { positions, sizes, phases, colors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const sz = new Float32Array(count);
    const ph = new Float32Array(count);
    const col = new Float32Array(count * 3);

    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#dbeafe'),
      new THREE.Color('#c7d2fe'),
      new THREE.Color('#f5d0fe'),
      new THREE.Color('#f9a8d4'),
      new THREE.Color('#7dd3fc'),
    ];

    for (let i = 0; i < count; i++) {
      const r = minRadius + Math.random() * (maxRadius - minRadius);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 62;

      sz[i] = minSize + Math.pow(Math.random(), 1.8) * (maxSize - minSize);
      ph[i] = Math.random() * Math.PI * 20;

      const c = palette[Math.floor(Math.random() * palette.length)];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    return { positions: pos, sizes: sz, phases: ph, colors: col };
  }, [count, minRadius, maxRadius, minSize, maxSize]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uMouse: { value: new THREE.Vector2(0, 0) },
      uScroll: { value: 0 },
      uMotion: { value: reducedMotion ? 0 : 1 },
      uSpeed: { value: speed },
      uParallax: { value: parallax },
      uSizeScale: { value: sizeScale },
    }),
    [speed, parallax, sizeScale]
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
        pointerRef.current.x * 0.14 + Math.sin(t * 0.14) * 0.05,
        0.04
      );
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        -pointerRef.current.y * 0.1,
        0.04
      );
    }
    if (lightRef.current) {
      lightRef.current.position.x = pointerRef.current.x * 9;
      lightRef.current.position.y = pointerRef.current.y * 6;
    }
  });

  return (
    <group ref={groupRef}>
      <ambientLight intensity={0.45} />
      <pointLight ref={lightRef} position={[2, 2, 7]} intensity={24} color="#ec4899" distance={28} />
      <pointLight position={[-9, -5, -4]} intensity={18} color="#6366f1" distance={30} />
      <pointLight position={[9, 6, -6]} intensity={16} color="#38bdf8" distance={30} />

      <Float speed={1.1} rotationIntensity={0.5} floatIntensity={0.7}>
        <mesh position={[-8.0, 3.8, -8]}>
          <icosahedronGeometry args={[1.2, 0]} />
          <meshStandardMaterial
            color="#818cf8"
            emissive="#4f46e5"
            emissiveIntensity={0.6}
            wireframe
            transparent
            opacity={0.42}
          />
        </mesh>
      </Float>

      <Float speed={1.35} rotationIntensity={0.7} floatIntensity={0.9}>
        <mesh position={[8.2, -3.4, -9]} rotation={[0.6, 0.2, 0.4]}>
          <torusGeometry args={[1.55, 0.035, 16, 64]} />
          <meshStandardMaterial color="#f472b6" emissive="#ec4899" emissiveIntensity={1.1} transparent opacity={0.65} />
        </mesh>
      </Float>

      <Float speed={0.85} rotationIntensity={0.45} floatIntensity={0.65}>
        <mesh position={[7.4, 4.3, -11]}>
          <octahedronGeometry args={[0.95, 0]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0ea5e9"
            emissiveIntensity={0.8}
            wireframe
            transparent
            opacity={0.48}
          />
        </mesh>
      </Float>
    </group>
  );
}

export default function CosmicCanvas({
  starCount = 2200,
  dustCount = 420,
  reducedMotion = false,
  enable3DFloaters = true,
}) {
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

  const deepCount = Math.round(starCount * 0.62);
  const midCount = Math.round(starCount * 0.3);
  const heroCount = Math.max(60, starCount - deepCount - midCount);

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden"
      style={{
        background:
          'radial-gradient(ellipse 80% 60% at 15% 12%, rgba(99, 102, 241, 0.26), transparent 60%), radial-gradient(ellipse 75% 55% at 85% 22%, rgba(236, 72, 153, 0.20), transparent 58%), radial-gradient(ellipse 70% 60% at 50% 88%, rgba(56, 189, 248, 0.16), transparent 62%), linear-gradient(180deg, #040510 0%, #07091c 50%, #040510 100%)',
      }}
      aria-hidden="true"
    >
      <WebGLErrorBoundary>
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 0, 12], fov: 58 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        >
          {/* Layer 1: Deep distant pinpoint stars */}
          <StarLayer
            count={deepCount}
            minRadius={16}
            maxRadius={34}
            minSize={0.9}
            maxSize={1.8}
            speed={0.018}
            parallax={0.28}
            sizeScale={1.35}
            pointerRef={pointerRef}
            scrollRef={scrollRef}
            reducedMotion={reducedMotion}
          />
          {/* Layer 2: Mid-field twinkling stars */}
          <StarLayer
            count={midCount}
            minRadius={9}
            maxRadius={22}
            minSize={1.4}
            maxSize={2.5}
            speed={0.036}
            parallax={0.58}
            sizeScale={1.75}
            pointerRef={pointerRef}
            scrollRef={scrollRef}
            reducedMotion={reducedMotion}
          />
          {/* Layer 3: Foreground Astra-inspired glowing flare stars */}
          <StarLayer
            count={heroCount}
            minRadius={4}
            maxRadius={15}
            minSize={2.7}
            maxSize={4.4}
            speed={0.055}
            parallax={1.05}
            sizeScale={2.15}
            pointerRef={pointerRef}
            scrollRef={scrollRef}
            reducedMotion={reducedMotion}
          />

          {!reducedMotion && (
            <Sparkles
              count={dustCount}
              scale={[26, 16, 20]}
              size={2.6}
              speed={0.3}
              opacity={0.55}
              color="#d8b4fe"
            />
          )}
          {enable3DFloaters && (
            <FloatingCosmicObjects pointerRef={pointerRef} reducedMotion={reducedMotion} />
          )}
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
}
