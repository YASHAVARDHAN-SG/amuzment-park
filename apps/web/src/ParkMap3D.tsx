import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { CatmullRomCurve3, Group, Vector3 } from "three";
import type { Ride } from "./types";

const ridePositions: Array<[number, number]> = [
  [-2.25, -1.25],
  [-0.65, -1.55],
  [2.2, -1.05],
  [1.8, 1.15],
  [0.05, 1.35],
  [-2.2, 0.75]
];

const paths = new CatmullRomCurve3([
  new Vector3(-3.2, 0.08, -0.5),
  new Vector3(-2.2, 0.08, -1.7),
  new Vector3(-0.4, 0.08, -1.3),
  new Vector3(1.25, 0.08, -1.8),
  new Vector3(3.1, 0.08, -0.5),
  new Vector3(2.1, 0.08, 1.5),
  new Vector3(0, 0.08, 1.8),
  new Vector3(-2.7, 0.08, 1.1)
]);

interface ParkMap3DProps {
  rides: Ride[];
  activeRideId: string | null;
  reducedMotion: boolean;
  onSelectRide: (rideId: string) => void;
}

interface RideLandmarkProps {
  ride: Ride;
  index: number;
  active: boolean;
  reducedMotion: boolean;
  onSelect: (rideId: string) => void;
}

function RideLandmark({ ride, index, active, reducedMotion, onSelect }: RideLandmarkProps) {
  const group = useRef<Group>(null);
  const wheel = useRef<Group>(null);
  const [x, z] = ridePositions[index % ridePositions.length] ?? [0, 0];

  useFrame((state, delta) => {
    if (group.current && !reducedMotion) {
      group.current.position.y = 0.2 + Math.sin(state.clock.elapsedTime * 1.5 + index) * 0.045;
      const targetScale = active ? 1.13 : 1;
      group.current.scale.lerp(new Vector3(targetScale, targetScale, targetScale), delta * 6);
    }
    if (wheel.current && !reducedMotion) wheel.current.rotation.z += delta * 0.16;
  });

  const onClick = (event: { stopPropagation: () => void }): void => {
    event.stopPropagation();
    onSelect(ride.id);
  };

  const color = active ? "#e8795f" : ride.status === "open" ? "#315d50" : "#b58a54";

  return (
    <group
      ref={group}
      position={[x, 0.2, z]}
      onClick={onClick}
      onPointerOver={(event) => event.stopPropagation()}
    >
      <mesh position={[0, 0.1, 0]} scale={[0.54, 0.08, 0.42]}>
        <sphereGeometry args={[1, 20, 12]} />
        <meshStandardMaterial color={active ? "#ffe0a6" : "#dce8d3"} />
      </mesh>
      {index % 3 === 0 ? (
        <>
          <group ref={wheel} position={[0, 1.12, 0]}>
            <mesh>
              <torusGeometry args={[0.57, 0.035, 8, 28]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh>
              <cylinderGeometry args={[0.035, 0.035, 1.12, 8]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.035, 0.035, 1.12, 8]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.09, 12, 12]} />
              <meshStandardMaterial color="#f1c979" />
            </mesh>
          </group>
          <mesh position={[-0.22, 0.55, 0]} rotation={[0, 0, -0.18]}>
            <cylinderGeometry args={[0.04, 0.07, 0.95, 8]} />
            <meshStandardMaterial color="#456c58" />
          </mesh>
          <mesh position={[0.22, 0.55, 0]} rotation={[0, 0, 0.18]}>
            <cylinderGeometry args={[0.04, 0.07, 0.95, 8]} />
            <meshStandardMaterial color="#456c58" />
          </mesh>
        </>
      ) : index % 3 === 1 ? (
        <>
          <mesh position={[0, 0.52, 0]}>
            <cylinderGeometry args={[0.24, 0.28, 0.82, 16]} />
            <meshStandardMaterial color="#e7ad61" />
          </mesh>
          <mesh position={[0, 1.02, 0]}>
            <coneGeometry args={[0.46, 0.3, 8]} />
            <meshStandardMaterial color={color} />
          </mesh>
          <mesh position={[0, 1.2, 0]}>
            <sphereGeometry args={[0.08, 12, 12]} />
            <meshStandardMaterial color="#f7dfaa" />
          </mesh>
        </>
      ) : (
        <>
          <mesh position={[0, 0.52, 0]}>
            <cylinderGeometry args={[0.12, 0.14, 0.9, 12]} />
            <meshStandardMaterial color="#d78162" />
          </mesh>
          <mesh position={[0, 0.98, 0]}>
            <coneGeometry args={[0.52, 0.28, 10]} />
            <meshStandardMaterial color={color} />
          </mesh>
        </>
      )}
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.62, 24]} />
        <meshBasicMaterial color={active ? "#e8795f" : "#315d50"} transparent opacity={0.12} />
      </mesh>
    </group>
  );
}

function ParkScenery() {
  return (
    <>
      <mesh position={[0, -0.2, 0]} receiveShadow>
        <boxGeometry args={[7.3, 0.35, 4.9]} />
        <meshStandardMaterial color="#dce8d2" roughness={0.9} />
      </mesh>
      <mesh position={[0, -0.015, 0]}>
        <boxGeometry args={[7.05, 0.08, 4.65]} />
        <meshStandardMaterial color="#a8c99e" roughness={1} />
      </mesh>
      <mesh position={[2.75, 0.035, 1.25]} rotation={[-Math.PI / 2, 0, -0.3]} scale={[0.72, 0.43, 1]}>
        <circleGeometry args={[1, 32]} />
        <meshStandardMaterial color="#91c8c0" roughness={0.35} />
      </mesh>
      <mesh position={[-2.9, 0.04, -1.65]} rotation={[-Math.PI / 2, 0, 0.2]} scale={[0.36, 0.65, 1]}>
        <circleGeometry args={[1, 24]} />
        <meshStandardMaterial color="#91c8c0" roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.06, 0]}>
        <tubeGeometry args={[paths, 80, 0.09, 8, false]} />
        <meshStandardMaterial color="#f4d9a8" roughness={0.8} />
      </mesh>
      {[
        [-3.1, -1.9], [-1.4, -1.9], [0.8, -1.95], [3.05, 0.75], [-3, 1.65], [0.9, 1.95]
      ].map(([x, z], index) => (
        <group key={index} position={[x ?? 0, 0, z ?? 0]}>
          <mesh position={[0, 0.2, 0]}>
            <cylinderGeometry args={[0.055, 0.08, 0.4, 7]} />
            <meshStandardMaterial color="#8f694c" />
          </mesh>
          <mesh position={[0, 0.5, 0]}>
            <sphereGeometry args={[0.27, 12, 10]} />
            <meshStandardMaterial color={index % 2 ? "#5d9568" : "#76a872"} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function ParkScene({ rides, activeRideId, reducedMotion, onSelectRide }: ParkMap3DProps) {
  const park = useRef<Group>(null);
  const rideList = useMemo(() => rides.slice(0, ridePositions.length), [rides]);

  useFrame((state) => {
    if (park.current && !reducedMotion) {
      park.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.2) * 0.035;
      park.current.rotation.x = -0.035 + Math.sin(state.clock.elapsedTime * 0.16) * 0.012;
      park.current.position.y = Math.sin(state.clock.elapsedTime * 0.4) * 0.025;
    }
    if (park.current && reducedMotion) {
      park.current.rotation.set(-0.035, 0, 0);
      park.current.position.y = 0;
    }
  });

  return (
    <>
      <ambientLight intensity={1.35} />
      <directionalLight position={[4, 8, 5]} intensity={2} />
      <group ref={park}>
        <ParkScenery />
        {rideList.map((ride, index) => (
          <RideLandmark
            key={ride.id}
            ride={ride}
            index={index}
            active={ride.id === activeRideId}
            reducedMotion={reducedMotion}
            onSelect={onSelectRide}
          />
        ))}
      </group>
    </>
  );
}

export default function ParkMap3D(props: ParkMap3DProps) {
  return (
    <Canvas
      className="park-map-canvas"
      dpr={[1, 1.5]}
      frameloop={props.reducedMotion ? "demand" : "always"}
      camera={{ position: [7, 8, 10], fov: 38 }}
      gl={{ alpha: true, antialias: true }}
      fallback={<div className="park-map-fallback">Your map is ready to explore.</div>}
    >
      <ParkScene {...props} />
    </Canvas>
  );
}
