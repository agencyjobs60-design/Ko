import { useEffect, useState } from "react";
import { useApp } from "../store.jsx";
import { ChatAgent } from "./ui.jsx";
import Landing from "./Landing.jsx";
import Dashboard from "./Dashboard.jsx";
import ModalHost, { Paywall } from "./Modals.jsx";
import { isActive } from "../lib/util.js";

const standalone = () => matchMedia("(display-mode:standalone)").matches || navigator.standalone;
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

function InstallBar() {
  const [dip, setDip] = useState(null), [show, setShow] = useState(false);
  useEffect(() => {
    const ok = () => !standalone() && !(localStorage.kd_inst > Date.now());
    const bip = (e) => { e.preventDefault(); setDip(e); setTimeout(() => ok() && setShow(true), 2500); };
    const done = () => setShow(false);
    addEventListener("beforeinstallprompt", bip); addEventListener("appinstalled", done);
    if (isIos && !standalone()) setTimeout(() => ok() && setShow(true), 3500);
    return () => { removeEventListener("beforeinstallprompt", bip); removeEventListener("appinstalled", done); };
  }, []);
  if (!show) return null;
  return (
    <div id="inst">
      <div style={{ flex: 1 }}><b>Install KoboDesk</b><p>{isIos ? "Tap Share, then 'Add to Home Screen'." : "Add it to your home screen: faster, works offline."}</p></div>
      {!isIos && <button className="btn sm" onClick={async () => { if (!dip) return; dip.prompt(); await dip.userChoice; setDip(null); setShow(false); }}>Install</button>}
      <button className="x dark" onClick={() => { setShow(false); localStorage.kd_inst = Date.now() + 7 * 864e5; }}>×</button>
    </div>
  );
}

export default function App() {
  const { S, A, logged } = useApp();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []); // re-check expiry while the app stays open
  const locked = logged && S.user && !isActive(S.user);
  // While the paywall shows, nothing behind it can be clicked, tabbed to or typed into, and any open dialog is closed.
  useEffect(() => { const r = document.getElementById("root"); if (r) r.inert = !!locked; if (locked && S.modal) A.set({ modal: null }); }, [locked]); // eslint-disable-line
  return (
    <>
      {logged ? <Dashboard /> : <Landing />}
      <ModalHost />
      {locked && <Paywall />}
      <InstallBar />
      <ChatAgent />
      <div id="toast" className={S.toastOn ? "on" : ""} role="status">{S.toast}</div>
    </>
  );
}
