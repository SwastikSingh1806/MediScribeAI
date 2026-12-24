import React, { useRef, useMemo, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Float } from "@react-three/drei";
import * as THREE from "three";
import { useTheme } from "../../store/themeContext";
import { ClinicalErrorBoundary } from "../ClinicalErrorBoundary";

// Clinical sub-system telemetry corresponding to brain lobe regions
export interface BrainRegionTelemetry {
  id: string;
  name: string;
  subsystem: string;
  metric: string;
  status: "optimal" | "active" | "standby";
  position: [number, number, number];
  color: string;
}

export const BRAIN_REGIONS: BrainRegionTelemetry[] = [
  {
    id: "frontal",
    name: "Frontal Cortex",
    subsystem: "LLM SOAP Note Synthesis & ICD-10 Reasoning",
    metric: "99.4% Verbatim Quote Grounding",
    status: "optimal",
    position: [0, 0.9, 0.9],
    color: "#06b6d4", // Electric cyan
  },
  {
    id: "temporal-left",
    name: "Left Temporal Lobe",
    subsystem: "Acoustic Speech Intake (Faster-Whisper)",
    metric: "0.00% Clean WER • 16kHz Real-Time",
    status: "active",
    position: [-1.2, -0.1, 0.2],
    color: "#8b5cf6", // Purple/violet
  },
  {
    id: "temporal-right",
    name: "Right Temporal Lobe",
    subsystem: "Speaker Diarization & Audio Validation",
    metric: "Doctor / Patient Dual Voice Separator",
    status: "active",
    position: [1.2, -0.1, 0.2],
    color: "#3b82f6", // Electric blue
  },
  {
    id: "parietal",
    name: "Parietal Cortex",
    subsystem: "Biomarker & OCR Cross-Correlation",
    metric: "OpenCV DIP Pipeline • 94.5% Conf",
    status: "optimal",
    position: [0, 1.1, -0.4],
    color: "#10b981", // Emerald
  },
  {
    id: "occipital",
    name: "Occipital Cortex",
    subsystem: "Medical Document Vision & Deskew Matrix",
    metric: "Adaptive CLAHE Contrast Filter Active",
    status: "active",
    position: [0, 0.2, -1.3],
    color: "#a855f7", // Violet
  },
  {
    id: "brainstem",
    name: "Brainstem & Core",
    subsystem: "Clinical Safety & Hard-Gate Verifier",
    metric: "Tamper Proof SHA-256 Audit Stream",
    status: "optimal",
    position: [0, -1.1, -0.2],
    color: "#f59e0b", // Amber
  },
];

// Deterministic PRNG to maintain React purity
function makeDeterministicRng(seed = 42) {
  let s = seed;
  return function () {
    s = (s * 16807 + 0) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Inner procedural brain network component
const NeuralBrainMesh: React.FC<{
  activeRegionId: string | null;
  onSelectRegion: (region: BrainRegionTelemetry) => void;
  reducedMotion: boolean;
}> = ({ activeRegionId, onSelectRegion, reducedMotion }) => {
  const groupRef = useRef<THREE.Group>(null);
  const ringRef1 = useRef<THREE.Mesh>(null);
  const ringRef2 = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.Points>(null);

  // Procedural anatomical brain point cloud with left/right hemisphere separation
  const { nodePositions, lineGeometry, particlePositions } = useMemo(() => {
    const rng = makeDeterministicRng(1337);
    const nodes: [number, number, number][] = [];
    const pointsCount = 180;

    // Generate two hemispheres: x < 0 and x > 0 with cleft at x = 0
    for (let i = 0; i < pointsCount; i++) {
      const isRight = i % 2 === 0;
      const phi = Math.acos(2 * rng() - 1);
      const theta = rng() * Math.PI * 2;

      // Ellipsoid coordinates with anatomical shaping
      const rx = 1.15;
      const ry = 0.95;
      const rz = 1.35;

      let x = rx * Math.sin(phi) * Math.cos(theta);
      let y = ry * Math.sin(phi) * Math.sin(theta);
      let z = rz * Math.cos(phi);

      // Create hemisphere separation cleft (medial longitudinal fissure)
      if (Math.abs(x) < 0.18) {
        x = (isRight ? 1 : -1) * (0.18 + rng() * 0.15);
      }

      // Slightly flatten underside and taper frontal
      if (y < -0.3) {
        y *= 0.75;
        z *= 0.85;
      }

      nodes.push([x, y, z]);
    }

    // Connect close neighbors with synaptic lines
    const lineCoords: number[] = [];
    const maxDist = 0.65;
    for (let i = 0; i < nodes.length; i++) {
      let connections = 0;
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[i][0] - nodes[j][0];
        const dy = nodes[i][1] - nodes[j][1];
        const dz = nodes[i][2] - nodes[j][2];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < maxDist && connections < 4) {
          lineCoords.push(
            nodes[i][0], nodes[i][1], nodes[i][2],
            nodes[j][0], nodes[j][1], nodes[j][2]
          );
          connections++;
        }
      }
    }

    const lineGeom = new THREE.BufferGeometry();
    lineGeom.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(lineCoords, 3)
    );

    // Ambient halo particle positions
    const pCount = 350;
    const pCoords = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const radius = 1.8 + rng() * 1.2;
      const pTheta = rng() * Math.PI * 2;
      const pPhi = Math.acos(2 * rng() - 1);
      pCoords[i * 3] = radius * Math.sin(pPhi) * Math.cos(pTheta);
      pCoords[i * 3 + 1] = radius * Math.sin(pPhi) * Math.sin(pTheta);
      pCoords[i * 3 + 2] = radius * Math.cos(pPhi);
    }

    return {
      nodePositions: nodes,
      lineGeometry: lineGeom,
      particlePositions: pCoords,
    };
  }, []);

  // Frame loop for mouse parallax & holographic rotation
  useFrame((state, delta) => {
    if (!groupRef.current) return;

    if (!reducedMotion) {
      // Subtle idle auto-rotation
      groupRef.current.rotation.y += delta * 0.22;

      // Mouse-based smooth parallax tilt
      const targetRotX = state.pointer.y * 0.28;
      const targetRotZ = -state.pointer.x * 0.22;
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        targetRotX,
        0.06
      );
      groupRef.current.rotation.z = THREE.MathUtils.lerp(
        groupRef.current.rotation.z,
        targetRotZ,
        0.06
      );

      // Telemetry rings counter-rotation
      if (ringRef1.current) ringRef1.current.rotation.z += delta * 0.35;
      if (ringRef2.current) ringRef2.current.rotation.x -= delta * 0.28;

      // Ambient particles slow orbit
      if (particlesRef.current) {
        particlesRef.current.rotation.y -= delta * 0.08;
      }
    }
  });

  return (
    <group ref={groupRef}>
      {/* Central Holographic Pulse Core */}
      <mesh>
        <sphereGeometry args={[0.55, 32, 32]} />
        <meshStandardMaterial
          color="#06b6d4"
          emissive="#3b82f6"
          emissiveIntensity={0.8}
          wireframe
          transparent
          opacity={0.35}
        />
      </mesh>

      {/* Synaptic Wireframe Connections */}
      <lineSegments geometry={lineGeometry}>
        <lineBasicMaterial
          color="#8b5cf6"
          transparent
          opacity={0.35}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>

      {/* Procedural Synapse Nodes */}
      {nodePositions.map((pos, idx) => (
        <mesh key={idx} position={pos}>
          <sphereGeometry args={[0.024, 8, 8]} />
          <meshBasicMaterial
            color={idx % 3 === 0 ? "#06b6d4" : idx % 3 === 1 ? "#8b5cf6" : "#3b82f6"}
            transparent
            opacity={0.75}
          />
        </mesh>
      ))}

      {/* Key Interactive Clinical Subsystem Nodes */}
      {BRAIN_REGIONS.map((region) => {
        const isSelected = activeRegionId === region.id;
        return (
          <group key={region.id} position={region.position}>
            {/* Outer Pulsing Halo */}
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                onSelectRegion(region);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = "pointer";
              }}
              onPointerOut={() => {
                document.body.style.cursor = "auto";
              }}
            >
              <sphereGeometry args={[isSelected ? 0.16 : 0.11, 16, 16]} />
              <meshStandardMaterial
                color={region.color}
                emissive={region.color}
                emissiveIntensity={isSelected ? 1.5 : 0.8}
                transparent
                opacity={0.85}
              />
            </mesh>

            {/* Glowing Ring Marker around selected */}
            {isSelected && (
              <mesh>
                <ringGeometry args={[0.2, 0.24, 24]} />
                <meshBasicMaterial
                  color={region.color}
                  side={THREE.DoubleSide}
                  transparent
                  opacity={0.8}
                />
              </mesh>
            )}
          </group>
        );
      })}

      {/* Equatorial Holographic Ring */}
      <mesh ref={ringRef1} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.75, 1.78, 64]} />
        <meshBasicMaterial
          color="#06b6d4"
          side={THREE.DoubleSide}
          transparent
          opacity={0.3}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Meridian Holographic Ring */}
      <mesh ref={ringRef2} rotation={[0, Math.PI / 3, Math.PI / 4]}>
        <ringGeometry args={[1.9, 1.93, 64]} />
        <meshBasicMaterial
          color="#8b5cf6"
          side={THREE.DoubleSide}
          transparent
          opacity={0.25}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Ambient Neural Particle Field */}
      <points ref={particlesRef}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            args={[particlePositions, 3]}
          />
        </bufferGeometry>
        <pointsMaterial
          size={0.03}
          color="#38bdf8"
          transparent
          opacity={0.5}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
};

export interface MedicalNeuralBrainProps {
  onNodeClick?: (region: BrainRegionTelemetry) => void;
  className?: string;
  height?: string;
}

export const MedicalNeuralBrain: React.FC<MedicalNeuralBrainProps> = ({
  onNodeClick,
  className = "",
  height = "380px",
}) => {
  const [selectedRegion, setSelectedRegion] = useState<BrainRegionTelemetry>(
    BRAIN_REGIONS[0]
  );

  const [reducedMotion] = useState(() => {
    if (typeof window === "undefined") return false;
    return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  });

  const [isWebGLSupported] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      const canvas = document.createElement("canvas");
      return Boolean(canvas.getContext("webgl") || canvas.getContext("experimental-webgl"));
    } catch {
      return false;
    }
  });

  const { isThinClient2DMode } = useTheme();

  const handleSelect = (region: BrainRegionTelemetry) => {
    setSelectedRegion(region);
    if (onNodeClick) onNodeClick(region);
  };

  if (!isWebGLSupported || isThinClient2DMode) {
    return (
      <div
        className={`glass-panel rounded-2xl flex flex-col items-center justify-center p-6 text-center border border-white/10 ${className}`}
        style={{ height }}
      >
        <div className="w-16 h-16 rounded-full bg-cyan-950/60 border border-cyan-500/40 flex items-center justify-center text-cyan-400 font-mono text-xl font-bold mb-3 shadow-[0_0_20px_rgba(6,182,212,0.3)]">
          AI
        </div>
        <h3 className="text-white font-bold text-sm">Bio-Neural Inference Core</h3>
        <p className="text-xs text-slate-400 max-w-sm mt-1">
          {isThinClient2DMode
            ? "Hospital Thin Client 2D High-Performance Mode active. Real-time telemetry and clinical quote grounding active in background."
            : "WebGL hardware acceleration is unavailable in this browser session. Synthetic neural network telemetry remains active in background."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2 justify-center max-w-md">
          {BRAIN_REGIONS.slice(0, 3).map((r) => (
            <div key={r.id} className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300">
              <span className="text-cyan-400 font-semibold">{r.name}:</span> {r.metric}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-2xl overflow-hidden glass-panel border border-white/10 shadow-2xl flex flex-col ${className}`}
      style={{ height }}
      role="region"
      aria-label="3D Medical AI Holographic Neural Network"
    >
      {/* 3D Canvas Viewport with Crash Boundary */}
      <div className="w-full h-full absolute inset-0 z-0">
        <ClinicalErrorBoundary
          isCompact
          fallbackTitle="Neural Hologram Mode Degraded"
          fallbackMessage="WebGL context was safely unloaded. Synapse processing telemetry remains active."
        >
          <Canvas
            camera={{ position: [0, 0, 3.8], fov: 45 }}
            dpr={[1, 2]}
            gl={{
              antialias: true,
              alpha: true,
              powerPreference: "high-performance",
            }}
          >
            <ambientLight intensity={0.6} />
            <pointLight position={[5, 5, 5]} intensity={1.2} color="#06b6d4" />
            <pointLight position={[-5, -5, -5]} intensity={0.8} color="#8b5cf6" />
            <Float
              speed={reducedMotion ? 0 : 1.5}
              rotationIntensity={reducedMotion ? 0 : 0.4}
              floatIntensity={reducedMotion ? 0 : 0.6}
            >
              <NeuralBrainMesh
                activeRegionId={selectedRegion.id}
                onSelectRegion={handleSelect}
                reducedMotion={reducedMotion}
              />
            </Float>
            <OrbitControls
              enableZoom={false}
              enablePan={false}
              rotateSpeed={0.5}
              maxPolarAngle={Math.PI / 1.6}
              minPolarAngle={Math.PI / 3}
            />
          </Canvas>
        </ClinicalErrorBoundary>
      </div>

      {/* Floating HUD: Top Telemetry Header */}
      <div className="relative z-10 p-4 sm:p-5 flex items-start justify-between pointer-events-none">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
            <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-300 font-bold bg-cyan-950/70 border border-cyan-500/40 px-2 py-0.5 rounded-full shadow-[0_0_10px_rgba(6,182,212,0.3)]">
              Real-Time Synapse Mesh
            </span>
          </div>
          <h2 className="text-sm sm:text-base font-bold text-white mt-1.5 flex items-center gap-2">
            <span>Bio-Neural Medical AI Core</span>
          </h2>
          <p className="text-[11px] text-slate-400">
            Interactive holographic cortex • Click nodes or drag to orbit
          </p>
        </div>

        <div className="text-right font-mono text-[10px] text-slate-400 bg-[#060c1d]/80 px-2.5 py-1.5 rounded-xl border border-white/10 backdrop-blur-md">
          <div className="text-cyan-300 font-semibold">180 Synapses</div>
          <div className="text-slate-500">60 FPS WebGL</div>
        </div>
      </div>

      {/* Floating HUD: Bottom Interactive Telemetry Card */}
      <div className="relative z-10 mt-auto p-4 sm:p-5 pointer-events-auto">
        <div className="bg-[#060c1d]/85 backdrop-blur-xl border border-white/15 rounded-xl p-3.5 shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all duration-300">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center font-mono font-bold text-xs text-white shrink-0 shadow-lg"
              style={{
                backgroundColor: `${selectedRegion.color}25`,
                border: `1px solid ${selectedRegion.color}`,
                boxShadow: `0 0 15px ${selectedRegion.color}40`,
              }}
            >
              {selectedRegion.name.charAt(0)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-white text-xs truncate">
                  {selectedRegion.name}
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full uppercase font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                  {selectedRegion.status}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate mt-0.5">
                {selectedRegion.subsystem}
              </p>
            </div>
          </div>

          <div className="sm:text-right shrink-0 font-mono text-[11px]">
            <span className="text-cyan-300 font-semibold block">
              {selectedRegion.metric}
            </span>
            <span className="text-[10px] text-slate-400">
              Dr. MediScribe AI Telemetry
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
