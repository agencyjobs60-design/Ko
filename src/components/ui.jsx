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

/* ---------- Website chat assistant: floating button -> chat window with minimize and close ---------- */
const WA_LINK = "https://wa.me/2348122330375?text=" + encodeURIComponent("Hello KoboDesk, I have a question.");
const HELLO = { from: "bot", t: "Hi! 👋 I'm the KoboDesk assistant. Ask me about prices, the free trial, features or how to get started." };
const OFFLINE = "I can't reach the server right now. Please try again, or contact our team on 08122330375 or emevine@gmail.com.";
const QUICK = ["Prices", "Free trial", "How it works", "Talk to a person"];

export function ChatAgent() {
  const [st, setSt] = useState("closed"); // closed | open | min
  const [msgs, setMsgs] = useState([HELLO]), [text, setText] = useState(""), [busy, setBusy] = useState(false), [unread, setUnread] = useState(false);
  const end = useRef(null), input = useRef(null), cur = useRef(st);
  cur.current = st;
  useEffect(() => { if (st === "open") { end.current && end.current.scrollIntoView && end.current.scrollIntoView({ block: "end" }); setUnread(false); } }, [msgs, st, busy]);
  const send = async (q) => {
    q = String(q ?? text).trim();
    if (!q || busy) return;
    setText(""); setMsgs((m) => [...m, { from: "me", t: q }]); setBusy(true);
    let r;
    try {
      const x = await fetch("/api/agent/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: q }) });
      const d = await x.json().catch(() => ({}));
      r = x.ok && d.reply ? d.reply : OFFLINE;
    } catch { r = OFFLINE; }
    setMsgs((m) => [...m, { from: "bot", t: r }]); setBusy(false);
    if (cur.current === "min") setUnread(true);
  };
  const close = () => { setSt("closed"); setMsgs([HELLO]); setText(""); setUnread(false); };
  if (st === "closed")
    return (
      <button className="chatfab" aria-label="Chat with the KoboDesk assistant" onClick={() => { setSt("open"); setTimeout(() => input.current && input.current.focus(), 50); }}>
        <span className="ico">💬</span><span className="lbl">Chat with us</span><i className="ping" aria-hidden="true" />
      </button>
    );
  const min = st === "min";
  return (
    <section className={"kdchat" + (min ? " min" : "")} role="dialog" aria-label="KoboDesk assistant">
      <header onClick={() => min && setSt("open")} style={min ? { cursor: "pointer" } : undefined}>
        <span className="av">🤖</span>
        <div className="ttl"><b>KoboDesk Assistant</b><small>{min && unread ? "New reply" : "Online · replies instantly"}</small></div>
        <button type="button" className="hb" aria-label={min ? "Expand chat" : "Minimize chat"} title={min ? "Expand" : "Minimize"} onClick={(e) => { e.stopPropagation(); setSt(min ? "open" : "min"); }}>{min ? "▢" : "–"}</button>
        <button type="button" className="hb" aria-label="Close chat" title="Close chat" onClick={(e) => { e.stopPropagation(); close(); }}>×</button>
        {min && unread && <i className="ping hd" aria-hidden="true" />}
      </header>
      {!min && (
        <>
          <div className="msgs" role="log" aria-live="polite">
            {msgs.map((m, i) => <div key={i} className={"msg " + m.from}>{m.t}</div>)}
            {busy && <div className="msg bot typing" aria-label="Typing"><i /><i /><i /></div>}
            <div ref={end} />
          </div>
          <div className="quick">{QUICK.map((q) => <button key={q} type="button" disabled={busy} onClick={() => send(q)}>{q}</button>)}</div>
          <form className="cin" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question…" maxLength={500} aria-label="Your message" />
            <button className="send" disabled={busy || !text.trim()} aria-label="Send">➤</button>
          </form>
          <a className="cwa" href={WA_LINK} target="_blank" rel="noopener">Prefer WhatsApp? Chat with us there →</a>
        </>
      )}
    </section>
  );
}
