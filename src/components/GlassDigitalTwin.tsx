"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, OrbitControls } from "@react-three/drei";
import { useRef } from "react";
import type { Mesh } from "three";

function Sensor() {
  return (
    <group position={[0, 3.05, 0]}>
      <mesh>
        <boxGeometry args={[2.3, 0.34, 0.72]} />
        <meshStandardMaterial color="#1d344d" metalness={0.55} roughness={0.28} />
      </mesh>
      {[-0.58, 0.58].map((x) => (
        <mesh key={x} position={[x, -0.19, 0]}>
          <cylinderGeometry args={[0.26, 0.26, 0.12, 32]} />
          <meshStandardMaterial color="#91a8bc" metalness={0.8} roughness={0.15} />
        </mesh>
      ))}
      <mesh position={[0, -0.42, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.22, 0.7, 32, 1, true]} />
        <meshBasicMaterial color="#20d5ec" transparent opacity={0.12} />
      </mesh>
    </group>
  );
}

function Water({ percentage }: { percentage: number }) {
  const mesh = useRef<Mesh>(null);
  const fill = percentage / 100;
  const targetHeight = -1.8 + 1.8 * fill;
  useFrame((_, delta) => {
    if (!mesh.current) return;
    const current = mesh.current.position.y;
    mesh.current.position.y += (targetHeight - current) * Math.min(delta * 3.2, 1);
  });
  return (
    <mesh ref={mesh} position={[0, -1.8, 0]} scale={[1, Math.max(0.02, fill), 1]}>
      <cylinderGeometry args={[1.42, 1.42, 3.6, 64]} />
      <meshPhysicalMaterial
        color="#20aeca"
        roughness={0.12}
        metalness={0.05}
        transmission={0.12}
        transparent
        opacity={0.78}
      />
    </mesh>
  );
}

export default function GlassDigitalTwin({ percentage, distanceCm }: { percentage: number; distanceCm: number }) {
  return (
    <div className="digital-twin">
      <Canvas
        camera={{ position: [5.2, 3.2, 7.2], fov: 36 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        dpr={[1, 1.75]}
      >
        <ambientLight intensity={1.2} />
        <directionalLight position={[4, 7, 5]} intensity={2.2} />
        <pointLight position={[-4, 2, 3]} color="#62d5ff" intensity={8} />
        <group position={[0, -0.1, 0]}>
          <mesh>
            <cylinderGeometry args={[1.55, 1.55, 3.72, 64, 1, true]} />
            <meshPhysicalMaterial
              color="#bdeeff"
              roughness={0.04}
              transmission={0.92}
              thickness={0.12}
              transparent
              opacity={0.32}
              side={2}
            />
          </mesh>
          <mesh position={[0, -1.78, 0]}>
            <cylinderGeometry args={[1.55, 1.55, 0.14, 64]} />
            <meshPhysicalMaterial color="#a8d9e8" roughness={0.1} transmission={0.5} transparent opacity={0.55} />
          </mesh>
          <mesh position={[0, 1.88, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.53, 0.07, 12, 64]} />
            <meshPhysicalMaterial color="#d0eff7" roughness={0.08} transmission={0.75} transparent opacity={0.72} />
          </mesh>
          <Water percentage={percentage} />
          <Sensor />
        </group>
        <OrbitControls enablePan={false} enableDamping minDistance={7} maxDistance={11} />
        <Environment preset="city" />
      </Canvas>
      <div className="twin-distance"><span>Sensor distance</span><strong>{distanceCm.toFixed(1)} cm</strong></div>
      <div className="twin-scale">
        {[100, 80, 60, 40, 20, 0].map((mark) => (
          <span key={mark} style={{ bottom: `${mark}%` }}>{mark}%</span>
        ))}
      </div>
    </div>
  );
}
