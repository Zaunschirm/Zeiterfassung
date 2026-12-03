import React, { useCallback, useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'hbz_desktop_view';
export const isDisplayFrame = () => new URLSearchParams(window.location.search).get('displayFrame') === '1';
export function canChooseDesktopView() {
  return !isDisplayFrame()
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches
    && !window.matchMedia('(display-mode: standalone)').matches
    && !window.navigator.standalone;
}

export default function DesktopViewShell() {
  const frame = useRef(null);
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY) === 'app' ? 'app' : 'desktop'; }
    catch { return 'desktop'; }
  });
  // Keep the frame mounted and its URL stable: changing view must retain drafts and login.
  const [source] = useState(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('displayFrame', '1');
    return url.href;
  });
  const sendMode = useCallback(() => {
    frame.current?.contentWindow?.postMessage({type:'hbz-display-mode',mode}, window.location.origin);
  }, [mode]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, mode); } catch { /* Storage can be disabled. */ }
    sendMode();
  }, [mode, sendMode]);

  useEffect(() => {
    const receive = (event) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === 'hbz-display-ready') { sendMode(); return; }
      if (event.data?.type !== 'hbz-display-route' || typeof event.data.hash !== 'string' || !event.data.hash.startsWith('#/') || event.data.hash.length > 2000) return;
      if (window.location.hash !== event.data.hash) window.history.replaceState(window.history.state, '', event.data.hash);
    };
    const navigate = () => frame.current?.contentWindow?.postMessage({type:'hbz-display-navigate',path:window.location.hash.slice(1) || '/'}, window.location.origin);
    window.addEventListener('message', receive);
    window.addEventListener('hashchange', navigate);
    return () => { window.removeEventListener('message', receive); window.removeEventListener('hashchange', navigate); };
  }, [sendMode]);

  return <div className={`desktop-view-shell desktop-view-shell--${mode}`}>
    <header className="desktop-view-toolbar">
      <strong>Zeiterfassung <span>· Ansicht am PC</span></strong>
      <div role="group" aria-label="Darstellung am PC">
        <button type="button" aria-pressed={mode==='desktop'} onClick={()=>setMode('desktop')}>Desktop-Ansicht</button>
        <button type="button" aria-pressed={mode==='app'} onClick={()=>setMode('app')}>App-Ansicht</button>
      </div>
    </header>
    <div className="desktop-view-stage">
      <iframe ref={frame} src={source} title="Zeiterfassung Arbeitsbereich" onLoad={sendMode}
        allow="camera 'self'; microphone 'self'; geolocation 'self'; clipboard-write 'self'; web-share 'self'; fullscreen 'self'" />
    </div>
  </div>;
}
