import { useEffect, useState } from 'react';
import { isSession, readStoredJson, routeFor, sampleSession, writeStoredJson, type Route, type Session } from './model';
import { Header } from './components/Shared';
import { Admin } from './pages/Admin';
import { Vote } from './pages/Vote';
import { Tally } from './pages/Tally';

const storageKey = 'cin_ufpe_votacao_frontend_v1';
function safeStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
function loadSession(): Session | null {
  const storage = safeStorage();
  if (!storage) return sampleSession();
  const saved = readStoredJson<unknown>(storage, storageKey);
  if (isSession(saved)) return saved;
  const initial = sampleSession();
  writeStoredJson(storage, storageKey, initial);
  return initial;
}
export default function App() {
  const [route, setRoute] = useState<Route>(() => routeFor(location.pathname));
  const [session, setSession] = useState<Session | null>(loadSession);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const resolved = routeFor(location.pathname);
    if (location.pathname !== resolved) history.replaceState(null, '', resolved);
    const pop = () => setRoute(routeFor(location.pathname));
    const sync = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      try {
        const parsed: unknown = JSON.parse(event.newValue);
        if (isSession(parsed)) setSession(parsed);
      } catch { /* ignora dados inválidos */ }
    };
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener('popstate', pop); window.addEventListener('storage', sync);
    return () => { clearInterval(timer); window.removeEventListener('popstate', pop); window.removeEventListener('storage', sync); };
  }, []);
  useEffect(() => { document.title = `${route === '/admin' ? 'Administrador de Votação' : route === '/voting' ? 'Sistema de Votação' : 'Apuração Pública'} — CIn | UFPE`; }, [route]);
  function navigate(next: Route) { if (location.pathname !== next) history.pushState(null, '', next); setRoute(next); window.scrollTo(0, 0); }
  function save(next: Session) { setSession(next); const storage = safeStorage(); if (storage) writeStoredJson(storage, storageKey, next); setNow(Date.now()); }
  const remaining = Math.max(0, (session?.endsAt ?? 0) - now);
  const closed = !!session && remaining <= 0;
  return <div className="app"><Header route={route} navigate={navigate} /><main>{route === '/admin' ? <Admin session={session} remaining={remaining} closed={closed} navigate={navigate} start={save} /> : route === '/voting' ? <Vote /> : <Tally session={session} remaining={remaining} closed={closed} navigate={navigate} />}</main><footer><div className="footer-inner"><div className="footer-brand"><img src="/assets/image_0e85d470.png" alt="Centro de Informática — UFPE" /><span>Centro de Informática — Universidade Federal de Pernambuco</span></div><span>Sistema Distribuído de Votação</span></div></footer></div>;
}
