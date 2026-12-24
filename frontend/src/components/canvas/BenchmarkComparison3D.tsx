import React, { useRef, useState, useMemo, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Float } from "@react-three/drei";
import * as THREE from "three";
import { BarChart3, Sparkles, TrendingUp, ShieldCheck } from "lucide-react";
import { useTheme } from "../../store/themeContext";

export interface BenchmarkComparison3DProps {
  aggregateSummary?: Record<string, any> | null;
  height?: string;
  className?: string;
}

type MetricKey =
  | "mean_composite_reward_mean"
  | "quote_support_rate_mean"
  | "unsupported_claim_rate_mean"
  | "fact_coverage_mean"
  | "invented_dose_count_mean";

interface MetricConfig {
  key: MetricKey;
  label: string;
  unit: string;
  maxVal: number;
  isLowerBetter: boolean;
  format: (val: number) => string;
}

const METRICS: MetricConfig[] = [
  {
    key: "mean_composite_reward_mean",
    label: "Composite Reward",
    unit: "",
    maxVal: 1.0,
    isLowerBetter: false,
    format: (v) => v.toFixed(4),
  },
  {
    key: "quote_support_rate_mean",
    label: "Quote Support Rate",
    unit: "%",
    maxVal: 100,
    isLowerBetter: false,
    format: (v) => `${v.toFixed(1)}%`,
  },
  {
    key: "unsupported_claim_rate_mean",
    label: "Unsupported Claims",
    unit: "%",
    maxVal: 40,
    isLowerBetter: true,
    format: (v) => `${v.toFixed(1)}%`,
  },
  {
    key: "fact_coverage_mean",
    label: "Fact Coverage",
    unit: "%",
    maxVal: 100,
    isLowerBetter: false,
    format: (v) => `${v.toFixed(1)}%`,
  },
  {
    key: "invented_dose_count_mean",
    label: "Invented Doses",
    unit: "",
    maxVal: 20,
    isLowerBetter: true,
    format: (v) => `${v.toFixed(1)}`,
  },
];

const MODEL_SCHEMES = [
  {
    name: "Base Model (Zero-Shot)",
    shortName: "Base",
    color: "#f43f5e", // Rose
    emissive: "#881337",
    x: -3.0,
  },
  {
    name: "Few-Shot Prompting",
    shortName: "Few-Shot",
    color: "#3b82f6", // Blue
    emissive: "#1e3a8a",
    x: -1.0,
  },
  {
    name: "Supervised Fine-Tuning (SFT)",
    shortName: "SFT",
    color: "#8b5cf6", // Violet
    emissive: "#4c1d95",
    x: 1.0,
  },
  {
    name: "GRPO Verifiable RL",
    shortName: "GRPO (RL)",
    color: "#06b6d4", // Cyan
    emissive: "#164e63",
    x: 3.0,
  },
];

// 3D Pillar Component with smooth dynamic height interpolation
const ModelPillar3D: React.FC<{
  x: number;
  color: string;
  emissive: string;
  targetHeight: number;
  isSelected: boolean;
  isBest: boolean;
  onClick: () => void;
  reducedMotion: boolean;
}> = ({ x, color, emissive, targetHeight, isSelected, isBest, onClick, reducedMotion }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const currentHeightRef = useRef<number>(targetHeight);

  useFrame((_, delta) => {
    if (!meshRef.current) return;
    const lerpSpeed = reducedMotion ? 1 : Math.min(delta * 4, 1);
    currentHeightRef.current = THREE.MathUtils.lerp(
      currentHeightRef.current,
      Math.max(0.2, targetHeight),
      lerpSpeed
    );

    const h = currentHeightRef.current;
    meshRef.current.scale.set(1, h, 1);
    meshRef.current.position.set(x, h / 2, 0);

    if (ringRef.current) {
      ringRef.current.position.set(x, h + 0.15, 0);
      if (!reducedMotion) {
        ringRef.current.rotation.z += delta * 1.5;
      }
    }
  });

  return (
    <group onClick={onClick}>
      {/* 3D Column Cylinder */}
      <mesh ref={meshRef} position={[x, targetHeight / 2, 0]}>
        <cylinderGeometry args={[0.42, 0.46, 1, 24]} />
        <meshStandardMaterial
          color={color}
          emissive={isSelected ? color : emissive}
          emissiveIntensity={isSelected ? 0.6 : 0.25}
          roughness={0.2}
          metalness={0.7}
          transparent
          opacity={0.88}
        />
      </mesh>

      {/* Floating Holographic Crown Ring for Best / Selected */}
      {(isBest || isSelected) && (
        <mesh ref={ringRef} position={[x, targetHeight + 0.15, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.55, 0.03, 16, 32]} />
          <meshBasicMaterial color={isBest ? "#34d399" : color} />
        </mesh>
      )}

      {/* Ground pedestal anchor */}
      <mesh position={[x, -0.05, 0]}>
        <cylinderGeometry args={[0.55, 0.6, 0.1, 24]} />
        <meshStandardMaterial color="#0b1129" metalness={0.9} roughness={0.3} />
      </mesh>
    </group>
  );
};

export const BenchmarkComparison3D: React.FC<BenchmarkComparison3DProps> = ({
  aggregateSummary,
  height = "380px",
  className = "",
}) => {
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>("mean_composite_reward_mean");
  const [selectedModelIdx, setSelectedModelIdx] = useState<number>(3); // Default to GRPO
  const [isWebGLSupported] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      const canvas = document.createElement("canvas");
      return Boolean(
        window.WebGLRenderingContext &&
          (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
      );
    } catch {
      return false;
    }
  });
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return false;
  });

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      const l = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
      mq.addEventListener("change", l);
      return () => mq.removeEventListener("change", l);
    }
  }, []);

  const currentMetricConfig = useMemo(
    () => METRICS.find((m) => m.key === selectedMetric) || METRICS[0],
    [selectedMetric]
  );

  // Compute pillar heights based on selected metric
  const pillarHeights = useMemo(() => {
    return MODEL_SCHEMES.map((model) => {
      const stats = aggregateSummary?.[model.name];
      if (!stats) return 1.0;
      const rawVal = stats[selectedMetric] ?? 0;
      const maxVal = currentMetricConfig.maxVal;

      if (currentMetricConfig.isLowerBetter) {
        // Invert height for lower-is-better metrics (e.g. fewer unsupported claims = taller pillar)
        const ratio = Math.max(0, (maxVal - rawVal) / maxVal);
        return 0.3 + ratio * 3.2;
      }
      const ratio = Math.min(1.0, Math.max(0, rawVal / maxVal));
      return 0.3 + ratio * 3.2;
    });
  }, [aggregateSummary, selectedMetric, currentMetricConfig]);

  const selectedModelData = MODEL_SCHEMES[selectedModelIdx];
  const selectedStats = aggregateSummary?.[selectedModelData.name];
  const baseStats = aggregateSummary?.["Base Model (Zero-Shot)"];

  const { isThinClient2DMode } = useTheme();

  // Fallback 2D view if WebGL is unavailable or Thin Client Mode is active
  if (!isWebGLSupported || isThinClient2DMode) {
    return (
      <div className={`glass-panel rounded-2xl p-5 border border-white/10 ${className}`}>
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold text-white">Empirical Benchmark Model Comparison</h3>
          </div>
          <span className="text-[10px] text-cyan-400 font-mono">
            {isThinClient2DMode ? "Hospital Thin Client (2D High-Performance)" : "2D Telemetry View"}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          {MODEL_SCHEMES.map((model) => {
            const stats = aggregateSummary?.[model.name];
            const val = stats?.[selectedMetric] ?? 0;
            return (
              <div key={model.name} className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
                <span className="text-[10px] text-slate-400 uppercase font-mono block">{model.shortName}</span>
                <span className="text-lg font-bold text-white font-mono mt-1 block">
                  {currentMetricConfig.format(val)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className={`glass-panel rounded-2xl p-4 sm:p-5 border border-white/10 shadow-2xl relative overflow-hidden flex flex-col ${className}`}>
      {/* Top Header & Metric Selector Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.08] relative z-10">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-violet-600/20 text-violet-400 flex items-center justify-center border border-violet-500/30 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white flex items-center gap-2 truncate">
              <span>Interactive 3D Benchmark Comparison</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-500/40 font-mono shrink-0">
                4 Held-Out Regimes
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              Click pillars or switch metrics to compare baseline vs GRPO verifiable policy
            </p>
          </div>
        </div>

        {/* Metric Selector Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setSelectedMetric(m.key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                selectedMetric === m.key
                  ? "bg-gradient-to-r from-violet-600 to-cyan-600 text-white shadow-md shadow-violet-600/30"
                  : "bg-slate-900/80 text-slate-400 hover:text-white border border-white/10"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main 3D Canvas Viewport */}
      <div className="relative w-full rounded-2xl bg-[#060c1d]/90 border border-white/10 overflow-hidden shadow-inner my-3" style={{ height }}>
        <Canvas
          camera={{ position: [0, 2.5, 6.2], fov: 42 }}
          dpr={[1, 2]}
          gl={{ antialias: true, alpha: true }}
        >
          <ambientLight intensity={0.7} />
          <pointLight position={[5, 8, 5]} intensity={1.5} color="#38bdf8" />
          <pointLight position={[-5, -4, -5]} intensity={0.8} color="#f43f5e" />
          <directionalLight position={[0, 6, 2]} intensity={0.9} />

          <Float speed={reducedMotion ? 0 : 0.8} floatIntensity={0.2} rotationIntensity={0.1}>
            <group position={[0, -0.6, 0]}>
              {MODEL_SCHEMES.map((model, idx) => (
                <ModelPillar3D
                  key={model.name}
                  x={model.x}
                  color={model.color}
                  emissive={model.emissive}
                  targetHeight={pillarHeights[idx]}
                  isSelected={selectedModelIdx === idx}
                  isBest={idx === 3}
                  onClick={() => setSelectedModelIdx(idx)}
                  reducedMotion={reducedMotion}
                />
              ))}

              {/* Grid Floor */}
              <gridHelper args={[9, 18, "#38bdf8", "#1e293b"]} position={[0, -0.05, 0]} />
            </group>
          </Float>

          <OrbitControls
            enablePan={false}
            enableZoom={true}
            minDistance={4}
            maxDistance={9}
            maxPolarAngle={Math.PI / 2 + 0.05}
            minPolarAngle={Math.PI / 6}
          />
        </Canvas>

        {/* Selected Model HUD Card Overlay (Top-Left) */}
        <div className="absolute top-3 left-3 bg-[#060c1d]/85 backdrop-blur-md border border-white/15 rounded-xl p-3 max-w-xs shadow-xl text-xs space-y-1.5 z-10 pointer-events-none">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-white text-xs">{selectedModelData.name}</span>
            <span
              className="text-[10px] px-2 py-0.5 rounded-full font-bold font-mono"
              style={{ backgroundColor: `${selectedModelData.color}25`, color: selectedModelData.color }}
            >
              {selectedModelData.shortName}
            </span>
          </div>

          <div className="flex items-baseline gap-2 pt-1 border-t border-white/10">
            <span className="text-xl font-bold font-mono text-cyan-300">
              {selectedStats ? currentMetricConfig.format(selectedStats[selectedMetric]) : "..."}
            </span>
            {selectedStats && (
              <span className="text-[11px] text-slate-400 font-mono">
                ±{selectedStats[`${selectedMetric.replace('_mean', '_std')}`] || 0}
              </span>
            )}
          </div>

          {baseStats && selectedModelIdx !== 0 && (
            <div className="text-[11px] text-emerald-400 flex items-center gap-1 font-medium">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>
                Baseline delta:{" "}
                {(
                  (selectedStats?.[selectedMetric] ?? 0) - (baseStats?.[selectedMetric] ?? 0)
                ).toFixed(2)}
              </span>
            </div>
          )}
        </div>

        {/* Instructions Overlay (Bottom-Right) */}
        <div className="absolute bottom-3 right-3 bg-[#060c1d]/80 backdrop-blur-md border border-white/10 px-3 py-1.5 rounded-xl text-[11px] font-mono text-slate-400 pointer-events-none">
          Click pillar to inspect • Drag to orbit
        </div>
      </div>

      {/* Model Legend Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
        {MODEL_SCHEMES.map((model, idx) => {
          const isSelected = selectedModelIdx === idx;
          const stats = aggregateSummary?.[model.name];
          const val = stats?.[selectedMetric];

          return (
            <button
              key={model.name}
              type="button"
              onClick={() => setSelectedModelIdx(idx)}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                isSelected
                  ? "bg-[#0a1538] border-cyan-400 shadow-md ring-1 ring-cyan-500/50"
                  : "bg-[#060c1d]/70 hover:bg-[#081230] border-white/10"
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: model.color }} />
                <span className="text-xs font-bold text-white truncate">{model.shortName}</span>
                {idx === 3 && (
                  <span title="Verifiable RL policy" className="ml-auto shrink-0">
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  </span>
                )}
              </div>
              <div className="text-xs font-mono font-semibold text-slate-300 mt-1">
                {val !== undefined ? currentMetricConfig.format(val) : "..."}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
