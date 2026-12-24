import React, { useRef, useState, useMemo, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Float, Html } from "@react-three/drei";
import * as THREE from "three";
import {
  Sparkles,
  Play,
  Pause,
  RotateCcw,
  ShieldCheck,
  Activity,
  Layers
} from "lucide-react";
import { useTheme } from "../../store/themeContext";

export interface PipelineStageInfo {
  id: "transcription" | "ocr" | "ai_analysis" | "doctor_review";
  name: string;
  tagline: string;
  badge: string;
  color: string;
  emissive: string;
  x: number;
  y: number;
  z: number;
  throughput: string;
  latency: string;
  accuracyOrMetric: string;
  governance: string;
  description: string;
  iconName: string;
}

const STAGES: PipelineStageInfo[] = [
  {
    id: "transcription",
    name: "Ambient Audio Transcription",
    tagline: "Faster-Whisper • 16kHz Real-Time Acoustic Intake",
    badge: "Stage 1: Ingestion",
    color: "#06b6d4", // Cyan
    emissive: "#083344",
    x: -4.5,
    y: 0,
    z: 0.5,
    throughput: "16,000 samples/sec",
    latency: "< 240 ms chunk latency",
    accuracyOrMetric: "7.4% Ambient WER (0.00% Clean)",
    governance: "Explicit patient consent gated before microphone opens",
    description: "Captures ambient clinician-patient dialogue with Faster-Whisper, generating synchronized timestamped utterances.",
    iconName: "mic",
  },
  {
    id: "ocr",
    name: "DIP & Document OCR",
    tagline: "OpenCV Computer Vision & Tesseract Processing",
    badge: "Stage 2: Vision Intake",
    color: "#3b82f6", // Blue
    emissive: "#1e3a8a",
    x: -1.5,
    y: 1.2,
    z: -0.5,
    throughput: "1.2 MB / document page",
    latency: "< 450 ms deskew & OCR",
    accuracyOrMetric: "-12.32% CER Delta (94.5% conf)",
    governance: "Preserves clinical image metadata and original pixel fidelity",
    description: "Applies CLAHE adaptive contrast, bilateral denoising, and Hough transform deskewing to raw lab orders and records.",
    iconName: "ocr",
  },
  {
    id: "ai_analysis",
    name: "Verifiable AI Analysis",
    tagline: "Qwen2.5 GRPO Policy & Deterministic Quote Gate",
    badge: "Stage 3: Offline AI Inference",
    color: "#8b5cf6", // Violet
    emissive: "#3b0764",
    x: 1.5,
    y: -0.2,
    z: 0.2,
    throughput: "45 tokens / sec on CPU",
    latency: "1.1s structured SOAP drafting",
    accuracyOrMetric: "0.9400 Reward • 0 Invented Doses",
    governance: "AI generates ONLY draft suggestions; quote-validator hard-gate active",
    description: "Extracts Chief Complaint, HPI, Physical Exam, and Plan. All medication quotes are strictly grounded in acoustic citations.",
    iconName: "ai",
  },
  {
    id: "doctor_review",
    name: "Attending Doctor Review",
    tagline: "Cryptographic SHA-256 Gate & Doctor Sign-Off",
    badge: "Stage 4: Clinician Sign-Off",
    color: "#10b981", // Emerald
    emissive: "#064e3b",
    x: 4.5,
    y: 0.2,
    z: 0,
    throughput: "100% human-verified",
    latency: "Immediate EHR persistence",
    accuracyOrMetric: "Zero unverified AI records allowed",
    governance: "Immutable doctor sign-off with tamper-evident cryptographic lock",
    description: "Attending physician reviews, edits, and electronically signs draft SOAP. The EHR note is permanently locked.",
    iconName: "doctor",
  },
];

// Helper to check WebGL availability
function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

// 3D Station Node with interactive hover, elevation, and pulsing core
interface StationNodeProps {
  stage: PipelineStageInfo;
  isSelected: boolean;
  onSelect: (stage: PipelineStageInfo) => void;
  reducedMotion: boolean;
}

const StationNode: React.FC<StationNodeProps> = ({
  stage,
  isSelected,
  onSelect,
  reducedMotion,
}) => {
  const meshRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);

  useFrame((_, delta) => {
    if (reducedMotion) return;
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * 0.8;
    }
    if (meshRef.current) {
      const targetScale = isSelected ? 1.15 : hovered ? 1.08 : 1.0;
      meshRef.current.scale.lerp(
        new THREE.Vector3(targetScale, targetScale, targetScale),
        delta * 6
      );
    }
  });

  return (
    <group
      ref={meshRef}
      position={[stage.x, stage.y, stage.z]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(stage);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = "auto";
      }}
    >
      <Float
        speed={reducedMotion ? 0 : 2}
        rotationIntensity={reducedMotion ? 0 : 0.2}
        floatIntensity={reducedMotion ? 0 : 0.4}
      >
        {/* Outer Glowing Energy Ring */}
        <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.9, 0.035, 16, 48]} />
          <meshStandardMaterial
            color={stage.color}
            emissive={stage.color}
            emissiveIntensity={isSelected || hovered ? 1.5 : 0.8}
            roughness={0.2}
            metalness={0.8}
          />
        </mesh>

        {/* Central Translucent Holographic Core Sphere */}
        <mesh position={[0, 0, 0]}>
          <sphereGeometry args={[0.55, 32, 32]} />
          <meshPhysicalMaterial
            color={stage.color}
            emissive={stage.emissive}
            emissiveIntensity={isSelected ? 1.2 : 0.5}
            roughness={0.15}
            metalness={0.3}
            transmission={0.65}
            transparent
            opacity={0.85}
            wireframe={false}
          />
        </mesh>

        {/* Inner Pulsing Core */}
        <mesh position={[0, 0, 0]}>
          <octahedronGeometry args={[0.3, 0]} />
          <meshStandardMaterial
            color="#ffffff"
            emissive={stage.color}
            emissiveIntensity={isSelected ? 2.5 : 1.2}
          />
        </mesh>

        {/* Floating 3D HTML Node Label */}
        <Html
          position={[0, -1.1, 0]}
          center
          distanceFactor={11}
          style={{ pointerEvents: "none" }}
        >
          <div
            className={`px-2.5 py-1 rounded-xl text-center whitespace-nowrap transition-all duration-300 backdrop-blur-md border ${
              isSelected
                ? "bg-slate-900/90 text-white font-bold border-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.4)] scale-105"
                : hovered
                ? "bg-slate-900/80 text-cyan-200 border-white/30"
                : "bg-slate-950/70 text-slate-300 border-white/10"
            }`}
          >
            <div className="text-[11px] font-semibold tracking-wide flex items-center justify-center gap-1">
              <span
                className="w-2 h-2 rounded-full inline-block"
                style={{ backgroundColor: stage.color }}
              />
              <span>{stage.name}</span>
            </div>
            <div className="text-[9px] text-slate-400 font-mono mt-0.5">
              {stage.badge}
            </div>
          </div>
        </Html>
      </Float>
    </group>
  );
};

// 3D Spline Path & Flowing Data Packets
interface SplineConnectionProps {
  start: [number, number, number];
  end: [number, number, number];
  color: string;
  isPaused: boolean;
  reducedMotion: boolean;
}

const SplineConnection: React.FC<SplineConnectionProps> = ({
  start,
  end,
  color,
  isPaused,
  reducedMotion,
}) => {
  // Construct a smooth 3D Catmull-Rom or Bezier curve
  const curve = useMemo(() => {
    const midX = (start[0] + end[0]) / 2;
    const midY = (start[1] + end[1]) / 2 + 0.6;
    const midZ = (start[2] + end[2]) / 2 + 0.3;
    const p0 = new THREE.Vector3(...start);
    const p1 = new THREE.Vector3(midX, midY, midZ);
    const p2 = new THREE.Vector3(...end);
    return new THREE.QuadraticBezierCurve3(p0, p1, p2);
  }, [start, end]);

  const tubeGeometry = useMemo(() => {
    return new THREE.TubeGeometry(curve, 32, 0.04, 8, false);
  }, [curve]);

  // Animated packets flowing along the curve
  const packetRef1 = useRef<THREE.Mesh>(null);
  const packetRef2 = useRef<THREE.Mesh>(null);
  const progress1 = useRef<number>(0.2);
  const progress2 = useRef<number>(0.7);

  useFrame((_, delta) => {
    if (reducedMotion || isPaused) return;

    progress1.current = (progress1.current + delta * 0.35) % 1.0;
    progress2.current = (progress2.current + delta * 0.35) % 1.0;

    if (packetRef1.current) {
      const pos1 = curve.getPoint(progress1.current);
      packetRef1.current.position.copy(pos1);
    }
    if (packetRef2.current) {
      const pos2 = curve.getPoint(progress2.current);
      packetRef2.current.position.copy(pos2);
    }
  });

  return (
    <group>
      {/* Semi-transparent glowing ribbon tube */}
      <mesh geometry={tubeGeometry}>
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={0.6}
          transparent
          opacity={0.45}
          roughness={0.3}
        />
      </mesh>

      {/* Packet 1 */}
      {!reducedMotion && (
        <>
          <mesh ref={packetRef1}>
            <sphereGeometry args={[0.09, 16, 16]} />
            <meshStandardMaterial
              color="#ffffff"
              emissive={color}
              emissiveIntensity={2.5}
            />
          </mesh>

          {/* Packet 2 */}
          <mesh ref={packetRef2}>
            <sphereGeometry args={[0.07, 16, 16]} />
            <meshStandardMaterial
              color="#ffffff"
              emissive={color}
              emissiveIntensity={2.0}
            />
          </mesh>
        </>
      )}
    </group>
  );
};

// 3D Scene Assembly
interface SceneProps {
  selectedStage: PipelineStageInfo;
  onSelectStage: (stage: PipelineStageInfo) => void;
  isPaused: boolean;
  reducedMotion: boolean;
}

const FlowScene: React.FC<SceneProps> = ({
  selectedStage,
  onSelectStage,
  isPaused,
  reducedMotion,
}) => {
  return (
    <>
      <ambientLight intensity={0.4} />
      <directionalLight position={[5, 8, 5]} intensity={1.2} />
      <pointLight position={[-4, 2, 2]} intensity={1.5} color="#06b6d4" />
      <pointLight position={[0, 4, -2]} intensity={1.5} color="#8b5cf6" />
      <pointLight position={[4, 2, 2]} intensity={1.5} color="#10b981" />

      {/* Camera Controls with gentle damping */}
      <OrbitControls
        enableZoom={false}
        enablePan={false}
        maxPolarAngle={Math.PI / 1.7}
        minPolarAngle={Math.PI / 3}
        maxAzimuthAngle={Math.PI / 4}
        minAzimuthAngle={-Math.PI / 4}
        rotateSpeed={0.5}
      />

      {/* 4 Pipeline Station Nodes */}
      {STAGES.map((stg) => (
        <StationNode
          key={stg.id}
          stage={stg}
          isSelected={selectedStage.id === stg.id}
          onSelect={onSelectStage}
          reducedMotion={reducedMotion}
        />
      ))}

      {/* Spline Connections */}
      {/* 1. Audio -> AI */}
      <SplineConnection
        start={[STAGES[0].x, STAGES[0].y, STAGES[0].z]}
        end={[STAGES[2].x, STAGES[2].y, STAGES[2].z]}
        color="#06b6d4"
        isPaused={isPaused}
        reducedMotion={reducedMotion}
      />

      {/* 2. OCR -> AI */}
      <SplineConnection
        start={[STAGES[1].x, STAGES[1].y, STAGES[1].z]}
        end={[STAGES[2].x, STAGES[2].y, STAGES[2].z]}
        color="#3b82f6"
        isPaused={isPaused}
        reducedMotion={reducedMotion}
      />

      {/* 3. AI -> Doctor Review */}
      <SplineConnection
        start={[STAGES[2].x, STAGES[2].y, STAGES[2].z]}
        end={[STAGES[3].x, STAGES[3].y, STAGES[3].z]}
        color="#8b5cf6"
        isPaused={isPaused}
        reducedMotion={reducedMotion}
      />
    </>
  );
};

export interface ClinicalDataFlow3DProps {
  height?: string;
  className?: string;
}

export const ClinicalDataFlow3D: React.FC<ClinicalDataFlow3DProps> = ({
  height = "380px",
  className = "",
}) => {
  const [selectedStage, setSelectedStage] = useState<PipelineStageInfo>(STAGES[2]); // Default: AI Analysis
  const [isPaused, setIsPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return false;
  });
  const [webGLSupported] = useState<boolean>(() => isWebGLAvailable());
  const { isThinClient2DMode } = useTheme();

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      const listener = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
      mq.addEventListener("change", listener);
      return () => mq.removeEventListener("change", listener);
    }
  }, []);

  return (
    <div
      className={`glass-panel border border-white/10 rounded-2xl overflow-hidden shadow-2xl relative flex flex-col ${className}`}
    >
      {/* Header Bar */}
      <div className="p-4 sm:p-5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/60">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-cyan-400" />
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <span>End-to-End Clinical Data Flow Pipeline (3D)</span>
              <span className="text-[10px] bg-cyan-950 text-cyan-300 px-2 py-0.5 rounded-full border border-cyan-500/40 font-mono">
                INTERACTIVE 4-STAGE ARCHITECTURE
              </span>
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Real-time visual trajectory: Ambient Audio Transcription → DIP & OCR → Verifiable AI Reasoning → Attending Doctor Approval.
          </p>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPaused(!isPaused)}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-mono"
            title={isPaused ? "Resume data flow animation" : "Pause data flow animation"}
          >
            {isPaused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5 text-amber-400" />}
            <span className="hidden sm:inline">{isPaused ? "Play" : "Pause"}</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedStage(STAGES[2])}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer flex items-center gap-1 text-xs"
            title="Reset to AI reasoning node"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Stage Selector Pills */}
      <div className="px-4 py-2 bg-slate-950/40 border-b border-white/[0.05] flex items-center gap-2 overflow-x-auto no-scrollbar">
        {STAGES.map((stage) => {
          const isActive = selectedStage.id === stage.id;
          return (
            <button
              key={stage.id}
              onClick={() => setSelectedStage(stage)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-2 border cursor-pointer ${
                isActive
                  ? "bg-slate-800 text-white border-cyan-400/60 shadow-[0_0_12px_rgba(6,182,212,0.25)]"
                  : "bg-slate-900/50 text-slate-400 border-white/5 hover:text-white hover:bg-slate-900"
              }`}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: stage.color }}
              />
              <span>{stage.name}</span>
            </button>
          );
        })}
      </div>

      {/* 3D Canvas or 2D Graceful Fallback */}
      <div className="relative w-full" style={{ height }}>
        {webGLSupported && !isThinClient2DMode ? (
          <Canvas
            camera={{ position: [0, 1.5, 7.5], fov: 45 }}
            dpr={[1, 2]}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
            className="w-full h-full"
          >
            <FlowScene
              selectedStage={selectedStage}
              onSelectStage={(s) => setSelectedStage(s)}
              isPaused={isPaused}
              reducedMotion={reducedMotion}
            />
          </Canvas>
        ) : (
          /* Graceful 2D Fallback for environments without WebGL or Thin Client Mode */
          <div className="w-full h-full p-6 flex flex-col justify-center items-center space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 w-full max-w-4xl">
              {STAGES.map((stg, i) => (
                <div
                  key={stg.id}
                  onClick={() => setSelectedStage(stg)}
                  className={`p-4 rounded-xl border cursor-pointer transition-all ${
                    selectedStage.id === stg.id
                      ? "bg-slate-900/90 border-cyan-400 shadow-lg text-white"
                      : "bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono mb-2">
                    <span className="text-slate-500">0{i + 1}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: stg.color }}
                    />
                  </div>
                  <h4 className="text-xs font-bold text-white mb-1">{stg.name}</h4>
                  <p className="text-[10px] text-slate-400 leading-tight">{stg.tagline}</p>
                </div>
              ))}
            </div>
            <div className="text-xs text-slate-400 font-mono flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>2D Hardware Accelerated Mode Active (WebGL Disabled or Unavailable)</span>
            </div>
          </div>
        )}

        {/* Floating Instruction Overlay */}
        <div className="absolute top-3 right-3 pointer-events-none hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-slate-400 bg-slate-950/80 px-2.5 py-1 rounded-lg border border-slate-800 backdrop-blur-md">
          <Activity className="w-3 h-3 text-cyan-400" />
          <span>Click node to inspect station telemetry</span>
        </div>
      </div>

      {/* Selected Station Telemetry HUD Footer */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-950 via-[#060c1d] to-slate-950 border-t border-white/[0.08]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border"
                style={{
                  backgroundColor: `${selectedStage.color}15`,
                  borderColor: `${selectedStage.color}50`,
                  color: selectedStage.color,
                }}
              >
                {selectedStage.badge}
              </span>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>{selectedStage.name}</span>
              </h3>
              <span className="text-xs text-slate-400 font-mono">
                — {selectedStage.tagline}
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              {selectedStage.description}
            </p>
          </div>

          {/* Quick Metrics Badges */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 shrink-0 font-mono text-xs">
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
              <span className="text-[10px] text-slate-500 uppercase block">Throughput</span>
              <span className="text-cyan-300 font-semibold block">{selectedStage.throughput}</span>
            </div>
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
              <span className="text-[10px] text-slate-500 uppercase block">Latency / SLA</span>
              <span className="text-emerald-300 font-semibold block">{selectedStage.latency}</span>
            </div>
            <div className="col-span-2 sm:col-span-1 bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
              <span className="text-[10px] text-slate-500 uppercase block">Key Metric</span>
              <span className="text-violet-300 font-semibold block">{selectedStage.accuracyOrMetric}</span>
            </div>
          </div>
        </div>

        {/* Regulatory Governance Rule Strip */}
        <div className="mt-3 pt-3 border-t border-white/[0.05] flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-slate-300 font-medium">Compliance Guardrail:</span>
          <span>{selectedStage.governance}</span>
        </div>
      </div>
    </div>
  );
};
