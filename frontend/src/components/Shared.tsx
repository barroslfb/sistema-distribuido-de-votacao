import type { ReactNode, MouseEvent } from 'react';
import { ArrowRight, CheckCircle2, CircleAlert, Clock, Info } from 'lucide-react';
import { countdown, type Route, type Session } from '../model';

const nav: { route: Route; label: string }[] = [
  { route: '/admin', label: 'Administrador' },
  { route: '/investigation', label: 'Apuração Pública' },
  { route: '/voting', label: 'Votação' },
];
export function Alert({ kind, title, children }: { kind: 'success' | 'error' | 'info'; title: string; children: ReactNode }) {
  const Icon = kind === 'success' ? CheckCircle2 : kind === 'error' ? CircleAlert : Info;
  return <div className={`alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon size={16} aria-hidden="true" /><div><strong>{title}</strong><div>{children}</div></div></div>;
}
export function Timer({ remaining, closed, compact = false }: { remaining: number; closed: boolean; compact?: boolean }) {
  const urgent = !closed && remaining <= 60000;
  return compact ? <div className={`timer-compact ${urgent ? 'urgent' : ''}`}><Clock size={16} aria-hidden="true" /><span>Tempo restante:</span> <b>{countdown(remaining)}</b></div>
    : <div><div className="metric-label">Tempo restante</div><div className={`metric-value ${urgent ? 'urgent' : ''} ${closed ? 'muted' : ''}`}>{countdown(remaining)} {closed && <span className="ended-label">Encerrado</span>}</div></div>;
}
export function LinkButton({ children, onClick, secondary = false }: { children: ReactNode; onClick: () => void; secondary?: boolean }) {
  return <button type="button" className={`text-link ${secondary ? 'secondary' : ''}`} onClick={onClick}>{children}<ArrowRight size={14} aria-hidden="true" /></button>;
}
export function SessionHeading({ session, closed, remaining, live = false }: { session: Session; closed: boolean; remaining: number; live?: boolean }) {
  return <div className="session-heading"><div><p className={`status ${closed ? 'closed' : ''}`}>Situação: {closed ? 'Encerrada' : 'Em andamento'}</p><h2>{session.title}</h2></div>{live ? <span className={`live ${closed ? 'closed' : ''}`}>{closed ? 'Resultado final' : '●  Simulação local'}</span> : <Timer remaining={remaining} closed={closed} compact />}</div>;
}
export function Header({ route, navigate }: { route: Route; navigate: (route: Route) => void }) {
  const quick: Route = route === '/voting' ? '/investigation' : '/voting';
  const click = (event: MouseEvent<HTMLAnchorElement>, target: Route) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault(); navigate(target);
  };
  const links = (mobile: boolean) => nav.map(item => <a key={item.route} href={item.route} onClick={e => click(e, item.route)} aria-current={route === item.route ? 'page' : undefined} className={route === item.route ? 'active' : ''}>{mobile && item.route === '/investigation' ? 'Apuração' : item.label}</a>);
  return <header className="top"><div className="red-line" /><div className="header-inner"><a className="brand" href="/investigation" onClick={e => click(e, '/investigation')} aria-label="CIn UFPE — Ir para Apuração Pública"><img src="/assets/image_2c118cdb.png" alt="" /><span><b>CIn</b><i>|</i><strong>UFPE</strong></span></a><nav className="desktop-nav" aria-label="Telas do sistema">{links(false)}</nav><a className="quick" href={quick} onClick={e => click(e, quick)}>{route === '/voting' ? 'Ver simulação' : 'Registrar voto'}</a></div><nav className="mobile-nav" aria-label="Telas do sistema (celular)">{links(true)}</nav></header>;
}
export function PageIntro({ title, children }: { title: string; children: ReactNode }) {
  return <header className="page-intro"><p className="eyebrow">Sistema Distribuído de Votação</p><h1>{title}</h1><p>{children}</p></header>;
}
export function Empty({ title, children, action, navigate }: { title: string; children: ReactNode; action: string; navigate: (route: Route) => void }) {
  return <div className="card empty"><h2>{title}</h2><p>{children}</p><button className="button" onClick={() => navigate('/admin')}>{action}</button></div>;
}
