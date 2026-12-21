<<<<<<< HEAD
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { CatmullRomCurve3, Group, MathUtils, Vector3, type Camera } from "three";
import type { Ride } from "./types";

const RIDE_POSITIONS: Array<[number, number]> = [
  [-1.8, -1.45],
  [-0.35, -1.65],
  [1.1, -1.5],
  [2.45, -0.35],
  [1.55, 1.2],
  [-0.4, 1.45],
  [-2.05, 0.45]
];

const PATH_LOOP = new CatmullRomCurve3([
  new Vector3(-3.2, 0.04, -0.3),
  new Vector3(-2.6, 0.04, -1.45),
  new Vector3(-1.2, 0.04, -1.85),
  new Vector3(0.4, 0.04, -1.95),
  new Vector3(1.9, 0.04, -1.5),
  new Vector3(3.0, 0.04, -0.45),
  new Vector3(2.85, 0.04, 0.9),
  new Vector3(1.5, 0.04, 1.8),
  new Vector3(-0.2, 0.04, 1.9),
  new Vector3(-1.85, 0.04, 1.6),
  new Vector3(-2.9, 0.04, 0.75)
], true);

const COASTER_TRACK = new CatmullRomCurve3([
  new Vector3(-1.2, 0.55, -2.55),
  new Vector3(0.5, 1.25, -2.6),
  new Vector3(2.1, 0.85, -2.45),
  new Vector3(3.3, 1.35, -1.75),
  new Vector3(3.6, 0.95, -0.65)
]);

const COASTER_SUPPORTS = [0.08, 0.32, 0.56, 0.8, 0.98].map((t) => COASTER_TRACK.getPointAt(t));

const TREES: Array<[number, number, number]> = [
  [-3.75, -1.45, 1.1], [-3.25, -2.05, 0.9], [-0.6, -2.35, 1], [1.25, -2.3, 0.85],
  [3.45, 1.95, 1.05], [-2.5, 2.0, 1], [-3.95, 0.95, 0.9], [0.55, 2.3, 0.9], [3.95, 0.55, 0.8]
];

const LAMPS: Array<[number, number]> = [
  [-3.05, 0.15], [-1.75, -1.7], [0.75, -1.95], [2.85, 0.25], [0.9, 1.92], [-1.0, 1.82], [-2.45, 2.1]
];

const WHEEL_POD_ANGLES = Array.from({ length: 10 }, (_, i) => (i / 10) * Math.PI * 2);
const CAROUSEL_SEAT_ANGLES = Array.from({ length: 6 }, (_, i) => (i / 6) * Math.PI * 2);

const BALLOON_ORIGIN: [number, number] = [1.5, 2.55];
const BALLOONS: Array<{ offset: [number, number, number]; color: string }> = [
  { offset: [0, 1.5, 0], color: "#e8795f" },
  { offset: [0.2, 1.78, 0.12], color: "#e8bd73" },
  { offset: [-0.16, 1.86, -0.08], color: "#5d9568" },
  { offset: [0.06, 2.08, 0.02], color: "#f3e2bd" }
];

const CLOUDS: Array<{ position: [number, number, number]; scale: number }> = [
  { position: [-1.6, 3.4, -1.2], scale: 1 },
  { position: [2.1, 3.75, -0.4], scale: 0.8 },
  { position: [0.3, 3.15, 1.8], scale: 0.65 }
];

const HOME_AZIMUTH = 0.55;
const HOME_POLAR = 0.95;
const HOME_RADIUS = 11.5;
const MIN_RADIUS = 6.5;
const MAX_RADIUS = 17;

=======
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

>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
interface ParkMap3DProps {
  rides: Ride[];
  activeRideId: string | null;
  reducedMotion: boolean;
  onSelectRide: (rideId: string) => void;
}

<<<<<<< HEAD
interface OrbitApi {
  zoom: (factor: number) => void;
  reset: () => void;
}

interface OrbitHandle {
  current: OrbitApi | null;
}

interface OrbitState {
  azimuth: number;
  polar: number;
  radius: number;
  goalAzimuth: number;
  goalPolar: number;
  goalRadius: number;
  target: Vector3;
  goalTarget: Vector3;
  dragging: boolean;
  pointers: Map<number, { x: number; y: number }>;
  pinch: number;
}

function pointerDistance(pointers: Map<number, { x: number; y: number }>): number {
  const [first, second] = Array.from(pointers.values());
  return first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
}

function clampRadius(radius: number): number {
  return MathUtils.clamp(radius, MIN_RADIUS, MAX_RADIUS);
}

function applyCamera(camera: Camera, state: OrbitState): void {
  camera.position.set(
    state.target.x + state.radius * Math.sin(state.polar) * Math.sin(state.azimuth),
    state.target.y + state.radius * Math.cos(state.polar),
    state.target.z + state.radius * Math.sin(state.polar) * Math.cos(state.azimuth)
  );
  camera.lookAt(state.target);
}

/* When motion is reduced, jump to the goal and draw one frame. */
function snapAndRender(camera: Camera, state: OrbitState, invalidate: () => void): void {
  state.azimuth = state.goalAzimuth;
  state.polar = state.goalPolar;
  state.radius = state.goalRadius;
  state.target.copy(state.goalTarget);
  applyCamera(camera, state);
  invalidate();
}

function OrbitCamera({ handle, focusX, focusZ, reducedMotion }: {
  handle: OrbitHandle;
  focusX: number;
  focusZ: number;
  reducedMotion: boolean;
}) {
  const { camera, gl, invalidate } = useThree();
  const stateRef = useRef<OrbitState>({
    azimuth: HOME_AZIMUTH,
    polar: HOME_POLAR,
    radius: HOME_RADIUS,
    goalAzimuth: HOME_AZIMUTH,
    goalPolar: HOME_POLAR,
    goalRadius: HOME_RADIUS,
    target: new Vector3(0, 0.5, 0),
    goalTarget: new Vector3(0, 0.5, 0),
    dragging: false,
    pointers: new Map(),
    pinch: 0
  });
  const state = stateRef.current;

  useEffect(() => {
    const element = gl.domElement;
    element.style.touchAction = "pan-y";
    element.style.cursor = "grab";

    const flush = (): void => {
      if (reducedMotion) snapAndRender(camera, state, invalidate);
    };
    const onPointerDown = (event: PointerEvent): void => {
      state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is optional; dragging still works without it.
      }
      if (state.pointers.size === 1) {
        state.dragging = true;
        element.style.cursor = "grabbing";
      } else if (state.pointers.size === 2) {
        state.dragging = false;
        state.pinch = pointerDistance(state.pointers);
      }
    };
    const onPointerMove = (event: PointerEvent): void => {
      const previous = state.pointers.get(event.pointerId);
      if (!previous) return;
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.pointers.size === 2) {
        const distance = pointerDistance(state.pointers);
        if (state.pinch > 0 && distance > 0) state.goalRadius = clampRadius(state.goalRadius * (state.pinch / distance));
        state.pinch = distance;
        flush();
        return;
      }
      if (!state.dragging) return;
      state.goalAzimuth -= dx * 0.006;
      state.goalPolar = MathUtils.clamp(state.goalPolar - dy * 0.004, 0.32, 1.28);
      flush();
    };
    const release = (event: PointerEvent): void => {
      state.pointers.delete(event.pointerId);
      if (state.pointers.size < 2) state.pinch = 0;
      if (state.pointers.size === 0) {
        state.dragging = false;
        element.style.cursor = "grab";
      }
    };
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      state.goalRadius = clampRadius(state.goalRadius * Math.exp(event.deltaY * 0.0012));
      flush();
    };

    element.addEventListener("pointerdown", onPointerDown);
    element.addEventListener("pointermove", onPointerMove);
    element.addEventListener("pointerup", release);
    element.addEventListener("pointercancel", release);
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerup", release);
      element.removeEventListener("pointercancel", release);
      element.removeEventListener("wheel", onWheel);
      element.style.cursor = "";
      element.style.touchAction = "";
    };
  }, [camera, gl, invalidate, reducedMotion, state]);

  useEffect(() => {
    state.goalTarget.set(focusX * 0.55, 0.5, focusZ * 0.55);
    if (reducedMotion) snapAndRender(camera, state, invalidate);
  }, [focusX, focusZ, camera, invalidate, reducedMotion, state]);

  useEffect(() => {
    handle.current = {
      zoom: (factor) => {
        state.goalRadius = clampRadius(state.goalRadius * factor);
        if (reducedMotion) snapAndRender(camera, state, invalidate);
      },
      reset: () => {
        state.goalAzimuth = HOME_AZIMUTH;
        state.goalPolar = HOME_POLAR;
        state.goalRadius = HOME_RADIUS;
        state.goalTarget.set(focusX * 0.55, 0.5, focusZ * 0.55);
        if (reducedMotion) snapAndRender(camera, state, invalidate);
      }
    };
    return () => {
      handle.current = null;
    };
  }, [camera, focusX, focusZ, handle, invalidate, reducedMotion, state]);

  useFrame((_, delta) => {
    if (!state.dragging && state.pointers.size === 0 && !reducedMotion) {
      state.goalAzimuth += delta * 0.05;
    }
    const easing = reducedMotion ? 1 : 1 - Math.exp(-delta * 7);
    state.azimuth += (state.goalAzimuth - state.azimuth) * easing;
    state.polar += (state.goalPolar - state.polar) * easing;
    state.radius += (state.goalRadius - state.radius) * easing;
    state.target.lerp(state.goalTarget, easing);
    applyCamera(camera, state);
  });

  return null;
}

=======
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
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
<<<<<<< HEAD
  const ring = useRef<Group>(null);
  const [hovered, setHovered] = useState(false);
  const { gl } = useThree();
  const [x, z] = RIDE_POSITIONS[index % RIDE_POSITIONS.length] ?? [0, 0];

  useEffect(() => {
    if (!hovered) return;
    const element = gl.domElement;
    element.style.cursor = "pointer";
    return () => {
      element.style.cursor = "grab";
    };
  }, [gl, hovered]);

  useFrame((state, delta) => {
    if (!group.current || reducedMotion) return;
    group.current.position.y = 0.06 + Math.sin(state.clock.elapsedTime * 1.5 + index) * 0.04;
    const target = active ? 1.16 : hovered ? 1.06 : 1;
    const current = group.current.scale.x;
    group.current.scale.setScalar(current + (target - current) * Math.min(1, delta * 7));
    if (wheel.current) wheel.current.rotation.z += delta * (active ? 0.9 : 0.18);
    if (ring.current) {
      ring.current.scale.setScalar(active ? 1 + Math.sin(state.clock.elapsedTime * 3) * 0.09 : 1);
      ring.current.rotation.z += delta * 0.4;
    }
  });

=======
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

>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
  const color = active ? "#e8795f" : ride.status === "open" ? "#315d50" : "#b58a54";

  return (
    <group
      ref={group}
<<<<<<< HEAD
      position={[x, 0.06, z]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(ride.id);
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <mesh position={[0, 0.1, 0]} scale={[0.54, 0.08, 0.42]} receiveShadow>
        <sphereGeometry args={[1, 20, 12]} />
        <meshStandardMaterial color={active ? "#ffe0a6" : "#e8f0e0"} roughness={0.9} />
=======
      position={[x, 0.2, z]}
      onClick={onClick}
      onPointerOver={(event) => event.stopPropagation()}
    >
      <mesh position={[0, 0.1, 0]} scale={[0.54, 0.08, 0.42]}>
        <sphereGeometry args={[1, 20, 12]} />
        <meshStandardMaterial color={active ? "#ffe0a6" : "#dce8d3"} />
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
      </mesh>
      {index % 3 === 0 ? (
        <>
          <group ref={wheel} position={[0, 1.12, 0]}>
<<<<<<< HEAD
            <mesh castShadow>
              <torusGeometry args={[0.57, 0.04, 8, 28]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh castShadow>
              <cylinderGeometry args={[0.035, 0.035, 1.12, 8]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
=======
            <mesh>
              <torusGeometry args={[0.57, 0.035, 8, 28]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh>
              <cylinderGeometry args={[0.035, 0.035, 1.12, 8]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh rotation={[0, 0, Math.PI / 2]}>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
              <cylinderGeometry args={[0.035, 0.035, 1.12, 8]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <mesh>
<<<<<<< HEAD
              <sphereGeometry args={[0.1, 12, 12]} />
              <meshStandardMaterial color="#f1c979" emissive="#e8bd73" emissiveIntensity={0.35} />
            </mesh>
          </group>
          <mesh position={[-0.22, 0.55, 0]} rotation={[0, 0, -0.18]} castShadow>
            <cylinderGeometry args={[0.04, 0.07, 0.95, 8]} />
            <meshStandardMaterial color="#456c58" />
          </mesh>
          <mesh position={[0.22, 0.55, 0]} rotation={[0, 0, 0.18]} castShadow>
=======
              <sphereGeometry args={[0.09, 12, 12]} />
              <meshStandardMaterial color="#f1c979" />
            </mesh>
          </group>
          <mesh position={[-0.22, 0.55, 0]} rotation={[0, 0, -0.18]}>
            <cylinderGeometry args={[0.04, 0.07, 0.95, 8]} />
            <meshStandardMaterial color="#456c58" />
          </mesh>
          <mesh position={[0.22, 0.55, 0]} rotation={[0, 0, 0.18]}>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
            <cylinderGeometry args={[0.04, 0.07, 0.95, 8]} />
            <meshStandardMaterial color="#456c58" />
          </mesh>
        </>
      ) : index % 3 === 1 ? (
        <>
<<<<<<< HEAD
          <mesh position={[0, 0.52, 0]} castShadow>
            <cylinderGeometry args={[0.24, 0.28, 0.82, 16]} />
            <meshStandardMaterial color="#e7ad61" />
          </mesh>
          <mesh position={[0, 1.02, 0]} castShadow>
=======
          <mesh position={[0, 0.52, 0]}>
            <cylinderGeometry args={[0.24, 0.28, 0.82, 16]} />
            <meshStandardMaterial color="#e7ad61" />
          </mesh>
          <mesh position={[0, 1.02, 0]}>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
            <coneGeometry args={[0.46, 0.3, 8]} />
            <meshStandardMaterial color={color} />
          </mesh>
          <mesh position={[0, 1.2, 0]}>
            <sphereGeometry args={[0.08, 12, 12]} />
<<<<<<< HEAD
            <meshStandardMaterial color="#f7dfaa" emissive="#e8bd73" emissiveIntensity={0.3} />
=======
            <meshStandardMaterial color="#f7dfaa" />
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
          </mesh>
        </>
      ) : (
        <>
<<<<<<< HEAD
          <mesh position={[0, 0.52, 0]} castShadow>
            <cylinderGeometry args={[0.12, 0.14, 0.9, 12]} />
            <meshStandardMaterial color="#d78162" />
          </mesh>
          <mesh position={[0, 0.98, 0]} castShadow>
=======
          <mesh position={[0, 0.52, 0]}>
            <cylinderGeometry args={[0.12, 0.14, 0.9, 12]} />
            <meshStandardMaterial color="#d78162" />
          </mesh>
          <mesh position={[0, 0.98, 0]}>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
            <coneGeometry args={[0.52, 0.28, 10]} />
            <meshStandardMaterial color={color} />
          </mesh>
        </>
      )}
<<<<<<< HEAD
      <group ref={ring} position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh>
          <ringGeometry args={[active ? 0.72 : 0.62, active ? 0.86 : 0.68, 40]} />
          <meshBasicMaterial color={active ? "#e8795f" : "#315d50"} transparent opacity={active ? 0.9 : 0.35} />
        </mesh>
      </group>
=======
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.62, 24]} />
        <meshBasicMaterial color={active ? "#e8795f" : "#315d50"} transparent opacity={0.12} />
      </mesh>
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
    </group>
  );
}

<<<<<<< HEAD
function FerrisWheel({ reducedMotion }: { reducedMotion: boolean }) {
  const wheel = useRef<Group>(null);
  useFrame((_, delta) => {
    if (wheel.current && !reducedMotion) wheel.current.rotation.z += delta * 0.22;
  });
  return (
    <group position={[-3.15, 0, -0.65]} rotation={[0, 0.42, 0]}>
      <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.72, 0.8, 0.16, 24]} />
        <meshStandardMaterial color="#d9c9a6" roughness={0.9} />
      </mesh>
      {[-0.34, 0.34].map((x) => (
        <mesh key={x} position={[x, 0.86, 0.02]} rotation={[0, 0, x < 0 ? -0.3 : 0.3]} castShadow>
          <cylinderGeometry args={[0.05, 0.07, 1.65, 8]} />
          <meshStandardMaterial color="#3f6557" />
        </mesh>
      ))}
      <group ref={wheel} position={[0, 1.55, 0.05]}>
        <mesh castShadow>
          <torusGeometry args={[0.92, 0.045, 10, 44]} />
          <meshStandardMaterial color="#e8795f" />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 4]}>
          <torusGeometry args={[0.55, 0.025, 8, 32]} />
          <meshStandardMaterial color="#f0d6a4" />
        </mesh>
        {WHEEL_POD_ANGLES.map((angle, index) => (
          <group key={index} rotation={[0, 0, angle]}>
            <mesh position={[0, 0.56, 0]}>
              <cylinderGeometry args={[0.012, 0.012, 0.5, 6]} />
              <meshStandardMaterial color="#f0d6a4" />
            </mesh>
            <mesh position={[0, 0.92, 0]}>
              <sphereGeometry args={[0.09, 10, 8]} />
              <meshStandardMaterial
                color={index % 2 ? "#e8bd73" : "#f3e2bd"}
                emissive={index % 2 ? "#e8bd73" : "#ffd9a0"}
                emissiveIntensity={0.45}
              />
            </mesh>
          </group>
        ))}
        <mesh>
          <sphereGeometry args={[0.13, 16, 16]} />
          <meshStandardMaterial color="#e8bd73" emissive="#e8bd73" emissiveIntensity={0.35} />
        </mesh>
      </group>
    </group>
  );
}

function Carousel({ reducedMotion }: { reducedMotion: boolean }) {
  const spinner = useRef<Group>(null);
  useFrame((_, delta) => {
    if (spinner.current && !reducedMotion) spinner.current.rotation.y += delta * 0.5;
  });
  return (
    <group position={[-3.15, 0, 1.68]}>
      <mesh position={[0, 0.07, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.78, 0.84, 0.14, 28]} />
        <meshStandardMaterial color="#e2d2ae" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.62, 0]} castShadow>
        <cylinderGeometry args={[0.07, 0.09, 1.1, 12]} />
        <meshStandardMaterial color="#f0d6a4" />
      </mesh>
      <group ref={spinner}>
        <mesh position={[0, 1.26, 0]} castShadow>
          <coneGeometry args={[1.0, 0.46, 16]} />
          <meshStandardMaterial color="#e8795f" />
        </mesh>
        <mesh position={[0, 1.53, 0]}>
          <sphereGeometry args={[0.09, 12, 12]} />
          <meshStandardMaterial color="#e8bd73" emissive="#e8bd73" emissiveIntensity={0.4} />
        </mesh>
        {CAROUSEL_SEAT_ANGLES.map((angle, index) => (
          <group key={index} rotation={[0, angle, 0]}>
            <mesh position={[0, 0.62, 0.58]} castShadow>
              <cylinderGeometry args={[0.022, 0.022, 0.95, 6]} />
              <meshStandardMaterial color="#f0d6a4" />
            </mesh>
            <mesh position={[0, 0.5, 0.58]} castShadow>
              <capsuleGeometry args={[0.07, 0.16, 4, 8]} />
              <meshStandardMaterial color={index % 2 ? "#e8bd73" : "#f7f0e0"} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

function Coaster({ reducedMotion }: { reducedMotion: boolean }) {
  const cart = useRef<Group>(null);
  useFrame((state) => {
    if (!cart.current || reducedMotion) return;
    const t = (state.clock.elapsedTime * 0.06) % 1;
    cart.current.position.copy(COASTER_TRACK.getPointAt(t));
    cart.current.lookAt(COASTER_TRACK.getPointAt((t + 0.01) % 1));
  });
  return (
    <group>
      <mesh castShadow>
        <tubeGeometry args={[COASTER_TRACK, 90, 0.045, 8, false]} />
        <meshStandardMaterial color="#e8795f" roughness={0.6} />
      </mesh>
      {COASTER_SUPPORTS.map((point, index) => (
        <mesh key={index} position={[point.x, point.y / 2, point.z]} castShadow>
          <cylinderGeometry args={[0.03, 0.045, point.y, 6]} />
          <meshStandardMaterial color="#a98a63" />
        </mesh>
      ))}
      <group ref={cart}>
        <mesh position={[0, 0.09, 0]} castShadow>
          <boxGeometry args={[0.2, 0.14, 0.32]} />
          <meshStandardMaterial color="#315d50" />
        </mesh>
        <mesh position={[0, 0.19, 0]}>
          <sphereGeometry args={[0.055, 10, 8]} />
          <meshStandardMaterial color="#ffe0a6" emissive="#e8bd73" emissiveIntensity={0.4} />
        </mesh>
      </group>
    </group>
  );
}

function ParkScenery({ reducedMotion }: { reducedMotion: boolean }) {
  const cloudRefs = useRef<Array<Group | null>>([]);

  useFrame((state) => {
    if (reducedMotion) return;
    cloudRefs.current.forEach((cloud, index) => {
      const baseX = CLOUDS[index]?.position[0] ?? 0;
      if (cloud) cloud.position.x = baseX + Math.sin(state.clock.elapsedTime * 0.12 + index * 2) * 0.5;
    });
  });

  return (
    <>
      <mesh position={[0, -0.28, 0]} receiveShadow>
        <cylinderGeometry args={[4.5, 4.8, 0.56, 64]} />
        <meshStandardMaterial color="#cdd9c2" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.0, 0]} receiveShadow>
        <cylinderGeometry args={[4.34, 4.42, 0.06, 64]} />
        <meshStandardMaterial color="#a8c99e" roughness={1} />
      </mesh>
      <mesh position={[2.95, 0.035, 0.55]} rotation={[-Math.PI / 2, 0, -0.3]} scale={[0.72, 0.4, 1]}>
        <circleGeometry args={[1, 32]} />
        <meshStandardMaterial color="#8fc6c0" roughness={0.25} metalness={0.1} />
      </mesh>
      <mesh position={[-0.35, 0.04, 0.1]} rotation={[-Math.PI / 2, 0, 0.2]} scale={[0.5, 0.3, 1]}>
        <circleGeometry args={[1, 24]} />
        <meshStandardMaterial color="#8fc6c0" roughness={0.25} metalness={0.1} />
      </mesh>
      <mesh position={[0, 0.035, 0]} receiveShadow>
        <tubeGeometry args={[PATH_LOOP, 120, 0.12, 8, true]} />
        <meshStandardMaterial color="#f4e2bb" roughness={0.85} />
      </mesh>

      {LAMPS.map(([x, z], index) => (
        <group key={`lamp-${index}`} position={[x, 0, z]}>
          <mesh position={[0, 0.3, 0]} castShadow>
            <cylinderGeometry args={[0.022, 0.03, 0.6, 6]} />
            <meshStandardMaterial color="#3f6557" />
          </mesh>
          <mesh position={[0, 0.64, 0]}>
            <sphereGeometry args={[0.065, 10, 10]} />
            <meshStandardMaterial color="#ffe6b0" emissive="#e8bd73" emissiveIntensity={0.9} />
          </mesh>
        </group>
      ))}

      <group position={[0, 0, 2.65]}>
        {[-0.5, 0.5].map((x) => (
          <mesh key={x} position={[x, 0.32, 0]} castShadow>
            <cylinderGeometry args={[0.07, 0.09, 0.64, 10]} />
            <meshStandardMaterial color="#3f6557" />
          </mesh>
        ))}
        <mesh position={[0, 0.68, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.05, 0.05, 1.2, 10]} />
          <meshStandardMaterial color="#e8bd73" />
        </mesh>
        <mesh position={[0, 0.86, 0]}>
          <sphereGeometry args={[0.09, 12, 12]} />
          <meshStandardMaterial color="#e8795f" emissive="#e8795f" emissiveIntensity={0.25} />
        </mesh>
      </group>

      {TREES.map(([x, z, size], index) => (
        <group key={`tree-${index}`} position={[x, 0, z]} scale={size}>
          <mesh position={[0, 0.18, 0]} castShadow>
            <cylinderGeometry args={[0.055, 0.08, 0.38, 7]} />
            <meshStandardMaterial color="#8f694c" />
          </mesh>
          <mesh position={[0, 0.48, 0]} castShadow>
            <sphereGeometry args={[0.26, 12, 10]} />
            <meshStandardMaterial color={index % 2 ? "#5d9568" : "#76a872"} roughness={0.9} />
          </mesh>
          <mesh position={[0.06, 0.68, 0.04]} castShadow>
            <sphereGeometry args={[0.16, 10, 8]} />
            <meshStandardMaterial color={index % 2 ? "#76a872" : "#5d9568"} roughness={0.9} />
          </mesh>
        </group>
      ))}

      <group position={[BALLOON_ORIGIN[0], 0, BALLOON_ORIGIN[1]]}>
        {BALLOONS.map(({ offset, color }, index) => (
          <group key={`balloon-${index}`}>
            <mesh position={offset} castShadow>
              <sphereGeometry args={[0.11, 12, 10]} />
              <meshStandardMaterial color={color} roughness={0.5} />
            </mesh>
            <mesh position={[offset[0], offset[1] - 0.18, offset[2]]}>
              <cylinderGeometry args={[0.004, 0.004, 0.36, 4]} />
              <meshStandardMaterial color="#ffffff" />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 0.05, 0]} castShadow>
          <boxGeometry args={[0.12, 0.12, 0.12]} />
          <meshStandardMaterial color="#8f694c" />
        </mesh>
      </group>

      <FerrisWheel reducedMotion={reducedMotion} />
      <Carousel reducedMotion={reducedMotion} />
      <Coaster reducedMotion={reducedMotion} />

      {CLOUDS.map((cloud, index) => (
        <group
          key={`cloud-${index}`}
          position={cloud.position}
          scale={cloud.scale}
          ref={(node) => {
            cloudRefs.current[index] = node;
          }}
        >
          {[
            { offset: [0, 0, 0] as [number, number, number], radius: 0.34, opacity: 0.82 },
            { offset: [0.32, -0.04, 0.04] as [number, number, number], radius: 0.25, opacity: 0.78 },
            { offset: [-0.3, -0.06, -0.02] as [number, number, number], radius: 0.22, opacity: 0.76 }
          ].map((puff, puffIndex) => (
            <mesh key={puffIndex} position={puff.offset}>
              <sphereGeometry args={[puff.radius, 14, 10]} />
              <meshBasicMaterial color="#fff7e8" transparent opacity={puff.opacity} />
            </mesh>
          ))}
        </group>
      ))}

      <mesh position={[0, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.55, 1.62, 64]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.28} />
      </mesh>
=======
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
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
    </>
  );
}

<<<<<<< HEAD
function ParkScene({ rides, activeRideId, reducedMotion, onSelectRide, orbit, focusX, focusZ }: ParkMap3DProps & {
  orbit: OrbitHandle;
  focusX: number;
  focusZ: number;
}) {
  const park = useRef<Group>(null);
  const rideList = rides.slice(0, RIDE_POSITIONS.length);

  useFrame((state) => {
    if (!park.current || reducedMotion) return;
    park.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.2) * 0.04;
    park.current.position.y = Math.sin(state.clock.elapsedTime * 0.4) * 0.025;
=======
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
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
  });

  return (
    <>
<<<<<<< HEAD
      <hemisphereLight args={["#fff6e4", "#78957f", 0.95]} />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[6, 10, 6]}
        intensity={1.9}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-camera-near={1}
        shadow-camera-far={30}
        shadow-bias={-0.0004}
      />
      <OrbitCamera handle={orbit} focusX={focusX} focusZ={focusZ} reducedMotion={reducedMotion} />
      <group ref={park}>
        <ParkScenery reducedMotion={reducedMotion} />
=======
      <ambientLight intensity={1.35} />
      <directionalLight position={[4, 8, 5]} intensity={2} />
      <group ref={park}>
        <ParkScenery />
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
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
<<<<<<< HEAD
  const orbit = useRef<OrbitApi | null>(null);
  const activeIndex = props.rides.findIndex((ride) => ride.id === props.activeRideId);
  const focus = RIDE_POSITIONS[Math.max(0, activeIndex) % RIDE_POSITIONS.length] ?? [0, 0];
  const focusX = focus[0] ?? 0;
  const focusZ = focus[1] ?? 0;

  return (
    <div className="park-map-stage">
      <Canvas
        className="park-map-canvas"
        dpr={[1, 1.5]}
        shadows
        frameloop={props.reducedMotion ? "demand" : "always"}
        camera={{ position: [6, 7.2, 9], fov: 36 }}
        gl={{ alpha: true, antialias: true }}
        fallback={<div className="park-map-fallback">Your map is ready to explore.</div>}
      >
        <ParkScene {...props} orbit={orbit} focusX={focusX} focusZ={focusZ} />
      </Canvas>
      <div className="map-controls" role="group" aria-label="Park map camera">
        <button type="button" onClick={() => orbit.current?.zoom(0.82)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => orbit.current?.zoom(1.22)} aria-label="Zoom out">−</button>
        <button type="button" className="map-reset" onClick={() => orbit.current?.reset()}>Reset view</button>
      </div>
    </div>
=======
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
>>>>>>> caf36c496d84f9fe8fb364bcc90c430b5fe11d84
  );
}
