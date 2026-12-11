import { useEffect, useRef, useState } from "react";
import { useApp } from "../store.jsx";
import { Tilt, Reveal, CountUp, Coin3D } from "./ui.jsx";

/* ---------- mock phone screens (same content as the original landing page) ---------- */
const ScreenClose = () => (
  <div className="sc">
    <div className="sb"><span>6:42 PM</span><span>OFFLINE OK · 94%</span></div>
    <div className="hd"><small>Wed, 25 Nov • Balogun Shop 2</small><div><b>Daily Shop Close</b></div>
      <div className="n"><small>Net daily profit</small><b>₦173,500</b><small>Sales ₦185,500 − Expenses ₦12,000</small></div></div>
    <div className="bd">
      <div className="bx"><div className="rw"><span>Cash in drawer</span><b>₦72,000</b></div><div className="rw"><span>Transfer / POS</span><b>₦113,500</b></div></div>
      <div className="bx">{[["Generator fuel", "6,000"], ["Transport", "3,500"], ["Nylon bags", "2,500"]].map(([a, b]) => <div className="rw" key={a}><span>{a}</span><b className="neg">−₦{b}</b></div>)}</div>
      <div className="mini gold">Close day &amp; share on WhatsApp</div>
    </div>
  </div>
);
const ScreenDebt = () => (
  <div className="sc">
    <div className="sb"><span>6:50 PM</span><span>ONLINE · 91%</span></div>
    <div className="hd"><small>Credit sales</small><div><b>Debtors owing you</b></div>
      <div className="n"><small>Total outstanding</small><b>₦47,500</b><small>3 customers</small></div></div>
    <div className="bd"><div className="bx">
      {[["Mama Chidi", "12 Nov", "18,000"], ["Alhaji Musa", "18 Nov", "22,500"], ["Blessing", "23 Nov", "7,000"]].map(([n, d, a]) => (
        <div className="rw" key={n}><span><b>{n}</b><br /><small>{d}</small></span><span><b className="amber">₦{a}</b> <span className="mini inline">Remind</span></span></div>
      ))}</div></div>
  </div>
);
const ScreenWA = () => (
  <div className="sc">
    <div className="sb"><span>6:52 PM</span><span>WhatsApp</span></div>
    <div className="wa"><p>Good evening Mama Chidi, a gentle reminder of your outstanding balance of ₦18,000 at Balogun Shop 2. Kindly settle at your earliest convenience. Thank you!</p><div className="tick">6:52 PM ✓✓</div></div>
    <div className="bd"><div className="mini">Send on WhatsApp</div></div>
  </div>
);

/* ---------- 3D hero stage ---------- */
const STEPS = [
  { net: 12500, sale: "+₦12,500", what: "Rice (50kg) · Cash" },
  { net: 38200, sale: "+₦25,700", what: "Transfer · POS" },
  { net: 36200, sale: "−₦2,000", what: "Generator fuel" },
  { net: 74700, sale: "+₦38,500", what: "Wholesale · Transfer" },
  { net: 173500, sale: "+₦98,800", what: "Closing sales" },
];

function HeroStage() {
  const ref = useRef(null);
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => (x + 1) % STEPS.length), 2600); return () => clearInterval(t); }, []);
  const move = (e) => {
    if (e.pointerType === "touch") return;
    const r = ref.current.getBoundingClientRect();
    ref.current.style.setProperty("--mx", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
    ref.current.style.setProperty("--my", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
  };
  const reset = () => { ref.current.style.setProperty("--mx", 0); ref.current.style.setProperty("--my", 0); };
  const st = STEPS[i];
  return (
    <div className="stage" ref={ref} onPointerMove={move} onPointerLeave={reset}>
      <div className="scene">
        <div className="floor" />
        <div className="glow" />

        <div className="layer phonelayer" style={{ "--d": 1 }}>
          <div className="floaty">
            <div className="phone3d">
              <div className="edge-l" /><div className="notch" />
              <div className="screen">
                <div className="sb"><span>6:42 PM</span><span>● ONLINE</span></div>
                <div className="hd"><small>Today · Balogun Shop 2</small>
                  <div className="n"><small>Net profit today</small><b><CountUp value={st.net} /></b>
                    <div className="bar"><i style={{ width: Math.min(100, (st.net / 173500) * 100) + "%" }} /></div></div></div>
                <div className="bd">
                  <div className="bx"><div className="rw"><span>Cash</span><b>₦72,000</b></div><div className="rw"><span>Transfer</span><b>₦113,500</b></div></div>
                  <div className="bx"><div className="rw"><span><b>Mama Chidi</b><br /><small>owes you</small></span><span className="mini inline">Remind</span></div></div>
                  <div className="mini gold">Close day</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="layer" style={{ "--d": 2.4, left: "-2%", top: "10%" }}>
          <div className="floaty slow"><div className="fcard" key={i}><span className="dot" /><div><b>{st.sale}</b><small>{st.what}</small></div></div></div>
        </div>
        <div className="layer" style={{ "--d": 3.2, right: "-3%", top: "34%" }}>
          <div className="floaty"><div className="fcard chat"><span className="emo">💬</span><div><b>Reminder sent</b><small>Mama Chidi · ₦18,000</small></div></div></div>
        </div>
        <div className="layer" style={{ "--d": 1.8, left: "1%", bottom: "12%" }}>
          <div className="floaty slow"><div className="fcard"><span className="emo">📶</span><div><b>Works offline</b><small>Syncs when data returns</small></div></div></div>
        </div>
        <div className="layer coinwrap" style={{ "--d": 3.6, right: "6%", bottom: "6%" }}><Coin3D size={104} speed={6} /></div>
        <div className="layer coinwrap" style={{ "--d": 2, left: "26%", bottom: "-2%" }}><Coin3D size={64} speed={8} delay={3} /></div>
        <div className="layer coinwrap" style={{ "--d": 4.4, right: "34%", top: "-2%" }}><Coin3D size={52} speed={5} delay={1} /></div>
      </div>
    </div>
  );
}

const FEATURES = [
  ["🧮", "Instant daily profit", "Log sales and expenses in seconds. See net profit, cash in drawer and transfers at closing time."],
  ["📒", "Never lose a debt", "Every “buy now, pay tomorrow” is tracked by name and phone, with a polite WhatsApp reminder in one tap."],
  ["📶", "Offline first", "No network at the market? Keep recording. Entries sync automatically when you're back online."],
  ["📦", "Stock that counts itself", "Sell an item and the quantity drops. Get a warning before you run out of your best sellers."],
  ["🧾", "Receipts & invoices", "Generate a clean PDF invoice for any sale and share it straight to the customer."],
  ["👥", "Staff & payroll", "Give attendants their own login. See who sold what and record salaries as expenses."],
];

export default function Landing() {
  const { A } = useApp();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const f = () => setScrolled(scrollY > 20); f(); addEventListener("scroll", f, { passive: true }); return () => removeEventListener("scroll", f); }, []);
  const start = () => A.openAuth("register");

  return (
    <div className="land">
      <div className="aurora" aria-hidden="true"><i /><i /><i /></div>

      <nav className={"lnav" + (scrolled ? " solid" : "")}>
        <div className="w row">
          <div className="logo"><i>₦</i><span>Kobo<b>Desk</b></span></div>
          <div className="row gap"><a className="nl" href="#how">Features</a><a className="nl" href="#pricing">Pricing</a>
            <button className="btn sm" onClick={() => A.openAuth("login")}>Log in</button></div>
        </div>
      </nav>

      <header className="hero"><div className="w herogrid">
        <div className="copy">
          <span className="eyebrow">🇳🇬 Built for Nigerian shop owners</span>
          <h1>Close your daily sales, expenses &amp; debtors in <em>60 seconds</em>. Just <em>₦100/day</em>.</h1>
          <p className="lead">Stop losing money to forgotten credit sales and messy exercise books. Works offline. No accounting jargon, just your real profit before you lock the shop.</p>
          <div className="cta left">
            <button className="btn big3d" onClick={start}>Start 7-day free trial →</button>
            <a className="btn glass" href="#how">See how it works</a>
          </div>
          <div className="chips"><span>✓ Works without data</span><span>✓ 1-tap WhatsApp reminders</span><span>✓ Cash vs transfer split</span></div>
        </div>
        <HeroStage />
      </div></header>

      <section id="how"><div className="w">
        <Reveal><h2>Everything a busy shop needs. Nothing it doesn't.</h2><p className="sub">Built for provision stores, boutiques, POS agents and wholesalers.</p></Reveal>
        <div className="grid3 persp">
          {FEATURES.map(([ic, t, p], i) => (
            <Reveal key={t} delay={(i % 3) * 90}>
              <Tilt className="fcard3d"><div className="ic3d">{ic}</div><h3>{t}</h3><p>{p}</p></Tilt>
            </Reveal>
          ))}
        </div>
      </div></section>

      <section className="showcase"><div className="w">
        <Reveal><h2>See KoboDesk in action</h2><p className="sub">This is what your shop screen looks like at closing time.</p></Reveal>
        <div className="mk">
          {[[ScreenClose, "1. Close your day"], [ScreenDebt, "2. Never lose a debt"], [ScreenWA, "3. One-tap reminder"]].map(([Sc, cap], i) => (
            <Reveal key={cap} delay={i * 120} className="phw" style={{ "--r": [16, 0, -16][i] + "deg" }}>
              <div className="ph"><Sc /></div><div className="cap">{cap}</div>
            </Reveal>
          ))}
        </div>
      </div></section>

      <section id="pricing"><div className="w">
        <Reveal><h2>Simple pricing</h2><p className="sub">Recover one forgotten ₦1,000 debt and you've paid for ten days. Start with a 7-day free trial.</p></Reveal>
        <div className="price persp">
          <Reveal><Tilt className="pcard"><h3>Daily</h3><div className="big">₦100</div><p>Pay as you go</p><span className="pl">1 day full access</span></Tilt></Reveal>
          <Reveal delay={100}><Tilt className="pcard"><span className="tag">SAVE ₦140</span><h3>Weekly</h3><div className="big">₦560</div><p>Just ₦80/day · 20% off</p><span className="pl">7 days · was ₦700</span></Tilt></Reveal>
          <Reveal delay={200}><Tilt className="pcard"><span className="tag">SAVE ₦900</span><h3>Monthly</h3><div className="big">₦2,100</div><p>Just ₦70/day · 30% off</p><span className="pl">30 days · was ₦3,000</span></Tilt></Reveal>
          <Reveal delay={300}><Tilt className="pcard hot"><span className="tag">BEST VALUE · SAVE ₦14,600</span><h3>Yearly</h3><div className="big">₦21,900</div><p>Just ₦60/day · 40% off</p><span className="pl">365 days · was ₦36,500</span></Tilt></Reveal>
        </div>
        <div className="cta"><button className="btn big3d" onClick={start}>Start free, no card needed</button></div>
      </div></section>

      <footer>© KoboDesk · Made for Nigerian shop owners · kobodesk.ng</footer>
    </div>
  );
}
