import React, { useState, useRef, useEffect } from "react";
import { useTheme } from "../store/themeContext";

export interface Elevated3DKPICardProps {
  title: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  icon: React.ReactNode;
  badge?: string;
  accentGlow?: "cyan" | "emerald" | "violet" | "blue" | "amber";
  onClick?: () => void;
  className?: string;
  children?: React.ReactNode;
}

export const Elevated3DKPICard: React.FC<Elevated3DKPICardProps> = ({
  title,
  value,
  subtitle,
  icon,
  badge,
  accentGlow = "blue",
  onClick,
  className = "",
  children
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [rotate, setRotate] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [sheenPosition, setSheenPosition] = useState<{ x: number; y: number; opacity: number }>({
    x: 50,
    y: 50,
    opacity: 0,
  });
  const [isHovered, setIsHovered] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return false;
  });

  const { isThinClient2DMode } = useTheme();

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      const listener = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
      mq.addEventListener("change", listener);
      return () => mq.removeEventListener("change", listener);
    }
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (reducedMotion || isThinClient2DMode || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    // Subtle 3D tilt angles (max +/- 7 degrees)
    const rotateY = ((x - centerX) / centerX) * 6;
    const rotateX = -((y - centerY) / centerY) * 6;

    setRotate({ x: rotateX, y: rotateY });
    setSheenPosition({
      x: (x / rect.width) * 100,
      y: (y / rect.height) * 100,
      opacity: 0.18,
    });
  };

  const handleMouseEnter = () => {
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    setRotate({ x: 0, y: 0 });
    setSheenPosition((prev) => ({ ...prev, opacity: 0 }));
  };

  const glowStyles = {
    cyan: {
      border: "hover:border-cyan-500/50 hover:shadow-[0_20px_45px_-10px_rgba(6,182,212,0.25)]",
      iconBg: "bg-cyan-950/60 text-cyan-400 border-cyan-500/30 shadow-[0_0_15px_rgba(6,182,212,0.2)]",
      badge: "bg-cyan-950/80 text-cyan-300 border-cyan-500/40",
    },
    emerald: {
      border: "hover:border-emerald-500/50 hover:shadow-[0_20px_45px_-10px_rgba(16,185,129,0.25)]",
      iconBg: "bg-emerald-950/60 text-emerald-400 border-emerald-500/30 shadow-[0_0_15px_rgba(16,185,129,0.2)]",
      badge: "bg-emerald-950/80 text-emerald-300 border-emerald-500/40",
    },
    violet: {
      border: "hover:border-violet-500/50 hover:shadow-[0_20px_45px_-10px_rgba(139,92,246,0.25)]",
      iconBg: "bg-violet-950/60 text-violet-400 border-violet-500/30 shadow-[0_0_15px_rgba(139,92,246,0.2)]",
      badge: "bg-violet-950/80 text-violet-300 border-violet-500/40",
    },
    blue: {
      border: "hover:border-blue-500/50 hover:shadow-[0_20px_45px_-10px_rgba(59,130,246,0.25)]",
      iconBg: "bg-blue-950/60 text-blue-400 border-blue-500/30 shadow-[0_0_15px_rgba(59,130,246,0.2)]",
      badge: "bg-blue-950/80 text-blue-300 border-blue-500/40",
    },
    amber: {
      border: "hover:border-amber-500/50 hover:shadow-[0_20px_45px_-10px_rgba(245,158,11,0.25)]",
      iconBg: "bg-amber-950/60 text-amber-400 border-amber-500/30 shadow-[0_0_15px_rgba(245,158,11,0.2)]",
      badge: "bg-amber-950/80 text-amber-300 border-amber-500/40",
    },
  }[accentGlow];

  return (
    <div
      ref={cardRef}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`glass-card-3d rounded-2xl p-5 relative overflow-hidden transition-all duration-200 select-none ${
        onClick ? "cursor-pointer" : ""
      } ${glowStyles.border} ${className}`}
      style={{
        transform: reducedMotion
          ? undefined
          : `perspective(1000px) rotateX(${rotate.x}deg) rotateY(${rotate.y}deg) translateY(${
              isHovered ? "-4px" : "0px"
            })`,
        transformStyle: "preserve-3d",
      }}
    >
      {/* Specular sheen gradient following mouse */}
      {!reducedMotion && (
        <div
          className="absolute inset-0 pointer-events-none transition-opacity duration-300 z-0"
          style={{
            background: `radial-gradient(circle 180px at ${sheenPosition.x}% ${sheenPosition.y}%, rgba(255, 255, 255, ${sheenPosition.opacity}), transparent 80%)`,
          }}
        />
      )}

      {/* Card Content with 3D translation depth */}
      <div className="relative z-10 flex flex-col justify-between h-full space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold block truncate">
              {title}
            </span>
            {badge && (
              <span
                className={`inline-block mt-1 text-[10px] font-mono px-2 py-0.5 rounded-full border ${glowStyles.badge}`}
              >
                {badge}
              </span>
            )}
          </div>
          <div className={`p-2.5 rounded-xl border shrink-0 transition-transform ${isHovered ? "scale-110" : ""} ${glowStyles.iconBg}`}>
            {icon}
          </div>
        </div>

        <div className="pt-1">
          <div className="text-2xl font-bold font-mono text-white tracking-tight">
            {value}
          </div>
          {subtitle && (
            <div className="text-xs text-slate-400 mt-1 leading-snug">
              {subtitle}
            </div>
          )}
        </div>

        {children}
      </div>
    </div>
  );
};
