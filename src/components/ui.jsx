import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ngn } from "../lib/util.js";

/** Card that tilts toward the pointer in 3D and shows a moving glare. Mouse/pen only (touch scroll stays smooth). */
export function Tilt({ children, max = 9, className = "", as: Tag = "div", style, ...rest }) {
  const ref = useRef(null);
  const move = (e) => {
    if (e.pointerType === "touch") return;
    const el = ref.current, r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--rx", ((0.5 - y) * max * 2).toFixed(2) + "deg");
    el.style.setProperty("--ry", ((x - 0.5) * max * 2).toFixed(2) + "deg");
    el.style.setProperty("--gx", (x * 100).toFixed(1) + "%");
    el.style.setProperty("--gy", (y * 100).toFixed(1) + "%");
  };
  const leave = () => { const el = ref.current; ["--rx", "--ry"].forEach((k) => el.style.setProperty(k, "0deg")); };
  return (
    <Tag ref={ref} className={"tilt " + className} onPointerMove={move} onPointerLeave={leave} style={style} {...rest}>
      {children}
      <span className="glare" aria-hidden="true" />
    </Tag>
  );
}

/** Fades + rotates a block into view as it scrolls on screen. */
export function Reveal({ children, delay = 0, className = "", as: Tag = "div", ...rest }) {
  const ref = useRef(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return setOn(true);
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag ref={ref} className={"reveal " + (on ? "in " : "") + className} style={{ transitionDelay: delay + "ms" }} {...rest}>
      {children}
    </Tag>
  );
}

/** Smoothly animates a number (₦ amounts) toward its latest value. */
export function CountUp({ value, format = ngn }) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const a = from.current, b = value;
    if (a === b || matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(b); from.current = b; return; }
    let raf; const t0 = performance.now(), dur = 700;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      setV(a + (b - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value]);
  return <>{format(v)}</>;
}

/** A real 3D coin: stacked discs give it thickness, it spins on the Y axis. */
export function Coin3D({ size = 120, speed = 7, delay = 0, className = "", style }) {
  const layers = Array.from({ length: 13 }, (_, i) => i);
  return (
    <div className={"coin " + className} style={{ "--s": size + "px", animationDuration: speed + "s", animationDelay: -delay + "s", ...style }} aria-hidden="true">
      {layers.map((i) => (
        <i key={i} className="edge" style={{ transform: `translateZ(${(i - 6) * 1.6}px)` }} />
      ))}
      <b className="face f">₦</b>
      <b className="face bk">₦</b>
    </div>
  );
}

/** Modal with a 3D entrance. Bottom sheet on phones. Escape / backdrop click closes. */
export function Modal({ onClose, children, wide, label, locked }) {
  useEffect(() => {
    const k = (e) => !locked && e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [onClose, locked]);
  return createPortal(
    <div className={"ov" + (locked ? " lock" : "")} onMouseDown={(e) => !locked && e.target === e.currentTarget && onClose()}>
      <div className={"mod" + (wide ? " big" : "")} role="dialog" aria-modal="true" aria-label={label}>
        {!locked && <button type="button" className="x" aria-label="Close" onClick={onClose}>×</button>}
        {children}
      </div>
    </div>,
    document.body
  );
}

export const Li = ({ children, onClick, as: T = "div", style }) => (
  <T className="li" onClick={onClick} style={style}>{children}</T>
);
