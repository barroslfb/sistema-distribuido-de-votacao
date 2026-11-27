import { useCallback, useEffect, useRef, useState } from 'react';
import { getSession, type VoteResult } from './api';
import { routeFor, type Route, type Session } from './model';
import { Header, Alert } from './components/Shared';
import { Admin } from './pages/Admin';
import { Vote } from './pages/Vote';
import { Tally } from './pages/Tally';

type Confirmation = Pick<Extract<VoteResult, { kind: 'success' }>, 'message' | 'warning'>;
function readConfirmation(): Confirmation | null {
  const value: unknown = history.state?.voteConfirmation;
  if (!value || typeof value !== 'object' || !('message' in value) || typeof value.message !== 'string') return null;
  return { message: value.message, ...('warning' in value && typeof value.warning === 'string' ? { warning: value.warning } : {}) };
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => routeFor(location.pathname));
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(readConfirmation);
  const requestId = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    const result = await getSession();
    if (id !== requestId.current) return;
    if (result.kind === 'ok') { setSession(result.session); setError(''); }
    else setError(result.message);
    setLoading(false);
  }, []);
  useEffect(() => {
    const requests = requestId;
    const resolved = routeFor(location.pathname);
    if (location.pathname !== resolved) history.replaceState(null, '', resolved);
    const pop = () => { setRoute(routeFor(location.pathname)); setConfirmation(readConfirmation()); };
    window.addEventListener('popstate', pop);
    let stopped = false;
    let poll: number | undefined;
    const pollOnce = async () => {
      await refresh();
      if (!stopped) poll = window.setTimeout(() => void pollOnce(), 5000);
    };
    void pollOnce();
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { stopped = true; requests.current++; clearTimeout(poll); clearInterval(timer); window.removeEventListener('popstate', pop); };
  }, [refresh]);
  useEffect(() => { document.title = `${route === '/admin' ? 'Administrador de Votação' : route === '/voting' ? 'Sistema de Votação' : 'Apuração Pública'} CIn | UFPE`; }, [route]);
  function navigate(next: Route) { if (location.pathname !== next) history.pushState(null, '', next); setConfirmation(null); setRoute(next); window.scrollTo(0, 0); }
  function voteAccepted(result: Extract<VoteResult, { kind: 'success' }>) {
    const notice: Confirmation = { message: result.message, ...(result.warning ? { warning: result.warning } : {}) };
    history.pushState({ voteConfirmation: notice }, '', '/investigation');
    setConfirmation(notice);
    setRoute('/investigation');
    window.scrollTo(0, 0);
  }
  const remaining = session ? Math.max(0, session.endsAt - (session.serverNow + Math.max(0, now - session.receivedAt))) : 0;
  const closed = session?.status === 'encerrada';
  return <div className="app"><Header /><main>
    {route === '/investigation' && confirmation && <div className="simulation-notice"><Alert kind="success" title="Voto registrado">{confirmation.message}</Alert>{confirmation.warning && <div className="vote-warning"><Alert kind="info" title="Aviso de publicação">{confirmation.warning}</Alert></div>}</div>}
    {loading ? <div className="card empty" role="status">Carregando votação...</div> : <>
      {error && <div className="simulation-notice"><Alert kind="error" title="Conexão com o servidor">{error} {session ? 'Os dados exibidos podem estar desatualizados; o envio está bloqueado até a reconexão.' : 'Tente novamente em instantes.'}</Alert></div>}
      {!error || session ? route === '/admin'
        ? <Admin session={session} remaining={remaining} closed={closed} navigate={navigate} refresh={refresh} unavailable={!!error} />
        : route === '/voting'
          ? <Vote key={session?.id ?? 'none'} session={session} remaining={remaining} closed={closed} onAccepted={voteAccepted} refresh={refresh} unavailable={!!error} />
          : <Tally session={session} remaining={remaining} closed={closed} navigate={navigate} /> : null}
    </>}
  </main><footer><div className="footer-inner"><div className="footer-brand"><img src="/assets/image_0e85d470.png" alt="Centro de Informática — UFPE" /><span>Centro de Informática Universidade Federal de Pernambuco</span></div><span>Sistema Distribuído de Votação<br />CIN0143 - Introdução aos Sistemas Distribuídos e Redes de Computadores</span></div></footer></div>;
}
