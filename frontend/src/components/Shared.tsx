import type { ReactNode } from 'react';
import { ArrowRight, CheckCircle2, CircleAlert, Clock, Info } from 'lucide-react';
import { countdown, type Session } from '../model';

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
export function SessionHeading({ session, closed, remaining, live = false, connected = true }: { session: Session; closed: boolean; remaining: number; live?: boolean; connected?: boolean }) {
  return <div className="session-heading"><div><p className={`status ${closed ? 'closed' : ''}`}>Situação: {closed ? 'Encerrada' : 'Em andamento'}</p><h2>{session.title}</h2></div>{live ? <span className={`live ${closed ? 'closed' : ''}`}>{closed ? 'Resultado final' : connected ? '●  Ao vivo' : 'Conexão interrompida'}</span> : <Timer remaining={remaining} closed={closed} compact />}</div>;
}
export function Header() {
  return <header className="top"><div className="red-line" /><div className="header-inner"><div className="brand"><img src="/assets/image_2c118cdb.png" alt="" /><span><b>CIn</b><i>|</i><strong>UFPE</strong></span></div></div></header>;
}
export function PageIntro({ title, children }: { title: string; children: ReactNode }) {
  return <header className="page-intro"><p className="eyebrow">Sistema Distribuído de Votação</p><h1>{title}</h1><p>{children}</p></header>;
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="card empty"><h2>{title}</h2><p>{children}</p></div>;
}
