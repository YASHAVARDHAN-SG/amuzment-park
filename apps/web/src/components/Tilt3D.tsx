import { motion, useReducedMotion, useSpring } from "motion/react";
import type { PointerEvent, ReactNode } from "react";

const SPRING = { stiffness: 240, damping: 22, mass: 0.6 };
const MAX_TILT = 14;

interface Tilt3DProps {
  className?: string;
  children: ReactNode;
  delay?: number;
  revealOnScroll?: boolean;
}

/* A card that tilts in 3D space toward the pointer. */
export default function Tilt3D({ className, children, delay = 0, revealOnScroll = false }: Tilt3DProps) {
  const reduced = useReducedMotion();
  const rotateX = useSpring(0, SPRING);
  const rotateY = useSpring(0, SPRING);

  function handleMove(event: PointerEvent<HTMLElement>): void {
    if (reduced || event.pointerType === "touch") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    rotateY.set(((event.clientX - rect.left) / rect.width - 0.5) * MAX_TILT);
    rotateX.set((0.5 - (event.clientY - rect.top) / rect.height) * MAX_TILT);
  }

  const revealProps = revealOnScroll
    ? { whileInView: { opacity: 1, y: 0 }, viewport: { once: true, amount: 0.2 } }
    : { animate: { opacity: 1, y: 0 } };

  return (
    <motion.article
      className={`tilt-card ${className ?? ""}`}
      initial={reduced ? false : { opacity: 0, y: 18 }}
      {...revealProps}
      transition={{ duration: 0.45, delay }}
      onPointerMove={handleMove}
      onPointerLeave={() => {
        rotateX.set(0);
        rotateY.set(0);
      }}
      style={{ rotateX, rotateY, transformPerspective: 900 }}
    >
      {children}
    </motion.article>
  );
}
