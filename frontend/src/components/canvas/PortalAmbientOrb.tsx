import React, { useRef, useMemo } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";

const FloatingLattice: React.FC = () => {
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const pointsRef = useRef<THREE.Points>(null);

  const particlePositions = useMemo(() => {
    const count = 90;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = (i * 2.399963) % (Math.PI * 2);
      const r = 2.8 + (i % 7) * 0.35;
      const y = ((i % 15) - 7) * 0.38;
      arr[i * 3] = Math.cos(theta) * r;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = Math.sin(theta) * r;
    }
    return arr;
  }, []);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (outerRef.current) {
      outerRef.current.rotation.y = t * 0.08;
      outerRef.current.rotation.x = Math.sin(t * 0.12) * 0.12;
    }
    if (innerRef.current) {
      innerRef.current.rotation.y = -t * 0.12;
      innerRef.current.rotation.z = t * 0.06;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.05;
      ringRef.current.rotation.x = Math.PI / 2.4 + Math.sin(t * 0.1) * 0.08;
    }
    if (pointsRef.current) {
      pointsRef.current.rotation.y = t * 0.03;
    }
  });

  return (
    <group>
      <mesh ref={outerRef}>
        <icosahedronGeometry args={[2.3, 1]} />
        <meshBasicMaterial color="#06b6d4" wireframe transparent opacity={0.14} />
      </mesh>
      <mesh ref={innerRef}>
        <octahedronGeometry args={[1.45, 0]} />
        <meshBasicMaterial color="#8b5cf6" wireframe transparent opacity={0.22} />
      </mesh>
      <mesh ref={ringRef}>
        <torusGeometry args={[3.2, 0.015, 8, 96]} />
        <meshBasicMaterial color="#3b82f6" transparent opacity={0.25} />
      </mesh>
      <points ref={pointsRef}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            args={[particlePositions, 3]}
          />
        </bufferGeometry>
        <pointsMaterial color="#67e8f9" size={0.045} transparent opacity={0.45} sizeAttenuation />
      </points>
    </group>
  );
};

/**
 * Lightweight, pointer-events-none ambient 3D medical lattice used exclusively
 * behind the /login role-selection cards so login forms stay instant & accessible.
 */
export const PortalAmbientOrb: React.FC = () => {
  return (
    <div
      className="fixed inset-0 pointer-events-none z-0 opacity-70"
      aria-hidden="true"
    >
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [0, 0, 7], fov: 45 }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
      >
        <FloatingLattice />
      </Canvas>
    </div>
  );
};

export default PortalAmbientOrb;
