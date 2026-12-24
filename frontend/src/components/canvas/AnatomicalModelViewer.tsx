import React, { useRef, useMemo, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Float } from "@react-three/drei";
import * as THREE from "three";
import {
  Activity,
  Dna,
  CheckCircle2
} from "lucide-react";
import { useTheme } from "../../store/themeContext";

// ==========================================
// 1. 3D CARDIOVASCULAR RHYTHM MESH (HEART)
// ==========================================
const CardiovascularMesh: React.FC<{
  wireframe: boolean;
  pulsing: boolean;
  reducedMotion: boolean;
}> = ({ wireframe, pulsing, reducedMotion }) => {
  const heartGroupRef = useRef<THREE.Group>(null);
  const aortaRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  // Procedural anatomical heart curves
  const heartShape = useMemo(() => {
    const shape = new THREE.Shape();
    const x = 0, y = 0;
    shape.moveTo(x + 0.25, y + 0.25);
    shape.bezierCurveTo(x + 0.25, y + 0.25, x + 0.2, y, x, y);
    shape.bezierCurveTo(x - 0.35, y, x - 0.35, y + 0.35, x - 0.35, y + 0.35);
    shape.bezierCurveTo(x - 0.35, y + 0.55, x - 0.15, y + 0.77, x + 0.25, y + 0.95);
    shape.bezierCurveTo(x + 0.65, y + 0.77, x + 0.85, y + 0.55, x + 0.85, y + 0.35);
    shape.bezierCurveTo(x + 0.85, y + 0.35, x + 0.85, y, x + 0.5, y);
    shape.bezierCurveTo(x + 0.35, y, x + 0.25, y + 0.25, x + 0.25, y + 0.25);
    return shape;
  }, []);

  const extrudeSettings = useMemo(
    () => ({
      depth: 0.45,
      bevelEnabled: true,
      bevelSegments: 16,
      steps: 4,
      bevelSize: 0.15,
      bevelThickness: 0.15,
    }),
    []
  );

  useFrame(({ clock }) => {
    if (!heartGroupRef.current) return;
    const t = clock.getElapsedTime();

    if (!reducedMotion) {
      heartGroupRef.current.rotation.y = t * 0.45;

      // Systolic pulse: sharp pump contraction followed by diastolic refill
      if (pulsing) {
        const beat = Math.sin(t * 3.5);
        const scale = 1.6 + (beat > 0.6 ? Math.pow(beat, 3) * 0.18 : 0);
        heartGroupRef.current.scale.set(scale, scale, scale);
      } else {
        heartGroupRef.current.scale.set(1.6, 1.6, 1.6);
      }

      if (ringRef.current) {
        ringRef.current.rotation.z = -t * 0.8;
      }
    }
  });

  return (
    <group ref={heartGroupRef} position={[0, -0.6, 0]}>
      {/* Ventricular Myocardium Body */}
      <mesh rotation={[0, 0, Math.PI]}>
        <extrudeGeometry args={[heartShape, extrudeSettings]} />
        <meshStandardMaterial
          color="#f43f5e"
          emissive="#e11d48"
          emissiveIntensity={0.65}
          wireframe={wireframe}
          roughness={0.2}
          metalness={0.7}
          transparent
          opacity={0.88}
        />
      </mesh>

      {/* Aortic Arch & Superior Vena Cava Tubes */}
      <mesh ref={aortaRef} position={[0.2, 0.9, 0]} rotation={[0, 0, Math.PI / 6]}>
        <torusGeometry args={[0.32, 0.08, 16, 32, Math.PI * 0.8]} />
        <meshStandardMaterial
          color="#38bdf8"
          emissive="#0284c7"
          emissiveIntensity={0.7}
          wireframe={wireframe}
        />
      </mesh>

      {/* Coronary Perfusion Vector Ring */}
      <mesh ref={ringRef} position={[0.25, 0.45, 0]}>
        <torusGeometry args={[0.85, 0.015, 16, 64]} />
        <meshBasicMaterial
          color="#06b6d4"
          transparent
          opacity={0.5}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
};

// ==========================================
// 2. 3D DOUBLE-HELIX DNA GENOMIC LATTICE
// ==========================================
const DnaLatticeMesh: React.FC<{
  wireframe: boolean;
  reducedMotion: boolean;
}> = ({ wireframe, reducedMotion }) => {
  const dnaGroupRef = useRef<THREE.Group>(null);

  const { strandA, strandB, rungs } = useMemo(() => {
    const pointsA: [number, number, number][] = [];
    const pointsB: [number, number, number][] = [];
    const rungList: { start: [number, number, number]; end: [number, number, number]; color: string }[] = [];

    const numPoints = 42;
    const height = 3.6;
    const radius = 0.8;
    const turns = 2.5;

    const colors = ["#06b6d4", "#8b5cf6", "#10b981", "#f59e0b"];

    for (let i = 0; i <= numPoints; i++) {
      const t = i / numPoints;
      const angle = t * Math.PI * 2 * turns;
      const y = (t - 0.5) * height;

      const xA = Math.cos(angle) * radius;
      const zA = Math.sin(angle) * radius;
      pointsA.push([xA, y, zA]);

      const xB = Math.cos(angle + Math.PI) * radius;
      const zB = Math.sin(angle + Math.PI) * radius;
      pointsB.push([xB, y, zB]);

      if (i % 2 === 0) {
        rungList.push({
          start: [xA, y, zA],
          end: [xB, y, zB],
          color: colors[(i / 2) % colors.length],
        });
      }
    }

    return { strandA: pointsA, strandB: pointsB, rungs: rungList };
  }, []);

  useFrame(({ clock }) => {
    if (!dnaGroupRef.current) return;
    if (!reducedMotion) {
      dnaGroupRef.current.rotation.y = clock.getElapsedTime() * 0.45;
    }
  });

  return (
    <group ref={dnaGroupRef}>
      {/* Sugar-Phosphate Strand A */}
      {strandA.map((pos, i) => (
        <mesh key={`a-${i}`} position={pos}>
          <sphereGeometry args={[0.07, 12, 12]} />
          <meshStandardMaterial
            color="#06b6d4"
            emissive="#06b6d4"
            emissiveIntensity={0.6}
            wireframe={wireframe}
          />
        </mesh>
      ))}

      {/* Sugar-Phosphate Strand B */}
      {strandB.map((pos, i) => (
        <mesh key={`b-${i}`} position={pos}>
          <sphereGeometry args={[0.07, 12, 12]} />
          <meshStandardMaterial
            color="#8b5cf6"
            emissive="#8b5cf6"
            emissiveIntensity={0.6}
            wireframe={wireframe}
          />
        </mesh>
      ))}

      {/* Base-Pair Hydrogen Bond Rungs */}
      {rungs.map((rung, i) => {
        const mid: [number, number, number] = [
          (rung.start[0] + rung.end[0]) / 2,
          (rung.start[1] + rung.end[1]) / 2,
          (rung.start[2] + rung.end[2]) / 2,
        ];
        const dx = rung.end[0] - rung.start[0];
        const dy = rung.end[1] - rung.start[1];
        const dz = rung.end[2] - rung.start[2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);

        return (
          <group key={`rung-${i}`} position={mid}>
            <mesh>
              <cylinderGeometry args={[0.022, 0.022, len, 8]} />
              <meshStandardMaterial
                color={rung.color}
                emissive={rung.color}
                emissiveIntensity={0.8}
                wireframe={wireframe}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
};

// ==========================================
// 3. MAIN INTERACTIVE VIEWER CONTROLLER
// ==========================================
export const AnatomicalModelViewer: React.FC = () => {
  const [modelType, setModelType] = useState<"cardio" | "dna">("cardio");
  const [wireframe, setWireframe] = useState(false);
  const [isPulsing, setIsPulsing] = useState(true);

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

  return (
    <div className="glass-panel border border-white/10 rounded-2xl p-5 shadow-2xl relative overflow-hidden space-y-4">
      {/* Header with Model Switcher Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
        <div className="flex items-center gap-2.5">
          <span className="p-2 bg-gradient-to-br from-violet-600/20 to-cyan-600/20 text-cyan-400 rounded-xl border border-white/10 shadow-[0_0_15px_rgba(6,182,212,0.15)]">
            <Activity className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <span>Interactive 3D Anatomical Engine</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-950/70 text-cyan-300 border border-cyan-500/40 font-mono">
                GPU WebGL 2.0
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Biophysical simulation models for patient education & clinical pathology review
            </p>
          </div>
        </div>

        {/* Model Selector Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-[#060c1d]/90 border border-white/10 rounded-xl">
          <button
            type="button"
            onClick={() => setModelType("cardio")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              modelType === "cardio"
                ? "bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-md shadow-rose-600/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Cardiovascular Mesh</span>
          </button>

          <button
            type="button"
            onClick={() => setModelType("dna")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              modelType === "dna"
                ? "bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-md shadow-cyan-600/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Dna className="w-3.5 h-3.5" />
            <span>Genomic Lattice</span>
          </button>
        </div>
      </div>

      {/* Main 3D Viewport with Floating Controls or Graceful Fallback */}
      {!isWebGLSupported || isThinClient2DMode ? (
        <div className="relative w-full h-[360px] sm:h-[420px] rounded-2xl bg-[#060c1d]/90 border border-white/10 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-600/30 to-cyan-500/30 border border-white/10 flex items-center justify-center text-cyan-300">
            <Activity className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-white font-bold text-sm">Biophysical Simulation Telemetry</h3>
            <p className="text-xs text-slate-400 max-w-md">
              {isThinClient2DMode
                ? "Hospital Thin Client 2D High-Performance Mode active. Real-time biophysical telemetry (Sinus Rhythm, 72 BPM, 62% EF) operational."
                : "Hardware WebGL rasterization is disabled in this environment. Clinical biometric metrics (Sinus Rhythm, 72 BPM, 62% EF) remain operational."}
            </p>
          </div>
        </div>
      ) : (
        <div className="relative w-full h-[360px] sm:h-[420px] rounded-2xl bg-[#060c1d]/90 border border-white/10 overflow-hidden shadow-inner group">
        <Canvas
          camera={{ position: [0, 0, 3.8], fov: 45 }}
          dpr={[1, 2]}
          gl={{ antialias: true, alpha: true }}
        >
          <ambientLight intensity={0.7} />
          <pointLight position={[5, 5, 5]} intensity={1.5} color="#38bdf8" />
          <pointLight position={[-5, -5, -5]} intensity={1} color="#f43f5e" />
          <Float speed={reducedMotion ? 0 : 1.2} floatIntensity={0.5}>
            {modelType === "cardio" ? (
              <CardiovascularMesh
                wireframe={wireframe}
                pulsing={isPulsing}
                reducedMotion={reducedMotion}
              />
            ) : (
              <DnaLatticeMesh
                wireframe={wireframe}
                reducedMotion={reducedMotion}
              />
            )}
          </Float>
          <OrbitControls
            enableZoom={true}
            enablePan={false}
            rotateSpeed={0.6}
            minDistance={2}
            maxDistance={6}
          />
        </Canvas>

        {/* Top-Right Viewport Controls Overlay */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
          <button
            type="button"
            onClick={() => setWireframe(!wireframe)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold backdrop-blur-md border transition-all cursor-pointer ${
              wireframe
                ? "bg-cyan-500/20 border-cyan-400 text-cyan-300 shadow-[0_0_10px_rgba(6,182,212,0.3)]"
                : "bg-[#060c1d]/80 border-white/10 text-slate-300 hover:text-white"
            }`}
            title="Toggle Wireframe Structural Inspection"
          >
            Wireframe: {wireframe ? "ON" : "OFF"}
          </button>

          {modelType === "cardio" && (
            <button
              type="button"
              onClick={() => setIsPulsing(!isPulsing)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold backdrop-blur-md border transition-all cursor-pointer ${
                isPulsing
                  ? "bg-rose-500/20 border-rose-400 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.3)]"
                  : "bg-[#060c1d]/80 border-white/10 text-slate-300 hover:text-white"
              }`}
              title="Toggle Systolic Pulse Animation"
            >
              Systole: {isPulsing ? "72 BPM" : "STATIC"}
            </button>
          )}
        </div>

        {/* Bottom Left Instructions Overlay */}
        <div className="absolute bottom-3 left-3 bg-[#060c1d]/80 backdrop-blur-md border border-white/10 px-3 py-1.5 rounded-xl text-[11px] font-mono text-slate-400 pointer-events-none">
          Click & drag to rotate • Scroll to zoom
        </div>
      </div>
      )}

      {/* Model Pathology Diagnostics Card */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10">
          <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
            Anatomical Target
          </span>
          <span className="font-semibold text-white text-sm">
            {modelType === "cardio" ? "Left Ventricle & Aorta" : "Double-Helix Polymer"}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10">
          <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
            Physiological State
          </span>
          <span className="font-semibold text-emerald-400 text-sm flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {modelType === "cardio" ? "Sinus Rhythm • Normal Ejection" : "Intact Telomere Structure"}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10">
          <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
            Clinical Telemetry
          </span>
          <span className="font-semibold text-cyan-300 text-sm font-mono">
            {modelType === "cardio" ? "Ejection Fraction: 62%" : "2.5 Turns • 42 Base Pairs"}
          </span>
        </div>
      </div>
    </div>
  );
};
