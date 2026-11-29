import { useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { createSession } from '../api';
import { codes, normalize, type Route, type Session } from '../model';
import { Alert, LinkButton, PageIntro, SessionHeading } from '../components/Shared';

export function Admin({ session, remaining, closed, navigate, refresh, unavailable }: { session: Session | null; remaining: number; closed: boolean; navigate: (route: Route) => void; refresh: () => Promise<void>; unavailable: boolean }) {
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(false);
  const [title, setTitle] = useState('');
  const [options, setOptions] = useState(['', '', '']);
  const [duration, setDuration] = useState('15');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const inFlight = useRef(false);
  const showForm = !session || creating;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || unavailable) return;
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = 'Informe o título da votação.';
    options.forEach((option, i) => { if (!option.trim()) next[`option${i}`] = `Informe a Opção ${codes[i]}.`; });
    options.forEach((option, i) => { if (option.trim() && options.some((other, j) => i !== j && normalize(option) === normalize(other))) next[`option${i}`] = 'As opções não podem ser iguais.'; });
    if (Object.values(next).includes('As opções não podem ser iguais.')) next.general = 'Corrija as opções repetidas antes de iniciar a votação.';
    if (!Number.isInteger(Number(duration)) || Number(duration) < 1 || Number(duration) > 43200 || !duration.trim()) next.duration = 'Informe um número inteiro entre 1 e 43.200 minutos.';
    setErrors(next);
    if (Object.keys(next).length) return;
    inFlight.current = true;
    setSubmitting(true);
    setServerError('');
    try {
      const result = await createSession(title.trim(), codes.map((code, i) => ({ code, label: options[i].trim() })), Number(duration));
      await refresh();
      if (result.kind === 'success') {
        setCreating(false); setCreated(true); setTitle(''); setOptions(['', '', '']); setDuration('15');
      } else setServerError(result.message + (result.kind === 'unknown' ? ' Confira a sessão atual antes de tentar novamente. Não houve reenvio automático.' : ''));
    } finally { inFlight.current = false; setSubmitting(false); }
  }
  return <><PageIntro title="Administrador de Votação">{showForm ? 'Defina o título, as três opções e a duração para iniciar uma votação.' : 'Consulte a votação atual ou inicie uma nova sessão quando desejar.'}</PageIntro>
    {!showForm && session ? <div className="card"><div className="card-body stack">
      {created && <Alert kind="success" title="Votação iniciada">A votação foi criada no servidor.</Alert>}
      <SessionHeading session={session} closed={closed} remaining={remaining} />
      <div className="options-summary"><p>Opções cadastradas · Duração configurada: <span className="mono">{session.duration} {session.duration === 1 ? 'minuto' : 'minutos'}</span></p><ul>{session.options.map(o => <li key={o.code}><span className="code">{o.code}</span>{o.label}</li>)}</ul></div>
      <div className="link-row"><LinkButton secondary onClick={() => navigate('/voting')}>Abrir tela de Votação</LinkButton></div>
    </div><div className="card-footer"><div><strong>Deseja criar uma nova votação?</strong><p>Ao iniciar uma nova votação, a sessão atual será substituída pela nova configuração.</p></div><button className="button" onClick={() => { setCreating(true); setCreated(false); setErrors({}); }}><Plus size={16} /> Criar nova votação</button></div></div>
    : <div className="card"><form onSubmit={submit} onChange={() => setCreating(true)} noValidate><div className="card-body form-stack">
      {errors.general && <Alert kind="error" title="Verifique os dados informados">{errors.general}</Alert>}
      {serverError && <Alert kind="error" title="Criação da votação">{serverError}</Alert>}
      <div><label htmlFor="title">Título da votação</label><input id="title" value={title} onChange={e => { setTitle(e.target.value); setErrors({}); }} placeholder="Ex.: Escolha do tema do seminário de Sistemas Distribuídos" aria-invalid={!!errors.title} aria-describedby={errors.title ? 'title-error' : undefined} />{errors.title && <p className="error-text" id="title-error" role="alert">{errors.title}</p>}</div>
      <fieldset><legend>Opções de voto</legend>{codes.map((code, i) => <div className="option-field" key={code}><label htmlFor={`option-${code}`}>Opção {code}</label><div className="option-input"><span className="code large">{code}</span><input id={`option-${code}`} value={options[i]} onChange={e => { setOptions(options.map((v, j) => j === i ? e.target.value : v)); setErrors({}); }} placeholder={['Ex.: Consenso e tolerância a falhas com Raft', 'Ex.: Mensageria assíncrona com RabbitMQ', 'Ex.: Observabilidade e rastreamento distribuído'][i]} aria-invalid={!!errors[`option${i}`]} aria-describedby={errors[`option${i}`] ? `error-${code}` : undefined} /></div>{errors[`option${i}`] && <p className="error-text indented" id={`error-${code}`} role="alert">{errors[`option${i}`]}</p>}</div>)}</fieldset>
      <div className="duration"><label htmlFor="duration">Duração da votação (em minutos)</label><input id="duration" className="mono" type="number" min="1" max="43200" step="1" value={duration} onChange={e => { setDuration(e.target.value); setErrors({}); }} aria-invalid={!!errors.duration} aria-describedby="duration-help" /><p id="duration-help" className={errors.duration ? 'error-text' : 'help'}>{errors.duration || 'Informe um valor inteiro entre 1 e 43.200 minutos (30 dias).'}</p></div>
    </div><div className="card-footer"><p>Todos os campos são obrigatórios. As opções devem ser distintas, desconsiderando maiúsculas, minúsculas e espaços repetidos.</p><div className="button-row">{session && <button type="button" className="button outline" disabled={submitting} onClick={() => setCreating(false)}>Cancelar</button>}<button className="button" type="submit" disabled={submitting || unavailable}>{submitting ? 'Iniciando...' : 'Iniciar votação'}</button></div></div></form></div>}</>;
}
