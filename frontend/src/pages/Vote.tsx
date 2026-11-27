import { useRef, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { submitVote, type VoteResult } from '../api';
import { cpfDigits, formatCpf, validCpf, type Code, type Session } from '../model';
import { Alert, Empty, PageIntro, SessionHeading } from '../components/Shared';

export function Vote({ session, remaining, closed, onAccepted, refresh, unavailable }: { session: Session | null; remaining: number; closed: boolean; onAccepted: (result: Extract<VoteResult, { kind: 'success' }>) => void; refresh: () => Promise<void>; unavailable: boolean }) {
  const [id, setId] = useState('');
  const [selected, setSelected] = useState<Code | ''>('');
  const [errors, setErrors] = useState<{ id?: string; option?: string }>({});
  const [outcome, setOutcome] = useState<VoteResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || !session || closed || unavailable) return;
    const next = {
      id: validCpf(id) ? undefined : 'Informe um CPF válido com 11 dígitos.',
      option: selected ? undefined : 'Selecione uma opção de voto.',
    };
    setErrors(next);
    if (next.id || next.option || !selected) return;
    inFlight.current = true;
    setSubmitting(true);
    setOutcome(null);
    try {
      const result = await submitVote(session.id, cpfDigits(id)!, selected);
      if (result.kind === 'success') onAccepted(result);
      else setOutcome(result);
      void refresh();
    } catch {
      setOutcome({ kind: 'unknown', message: 'Não foi possível confirmar se o voto foi registrado.' });
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return <>
    <PageIntro title="Sistema de Votação">Informe seu CPF, selecione uma opção e confirme o envio do seu voto.</PageIntro>
    {!session ? <Empty title="Ainda não há votação disponível">Aguarde o início de uma votação.</Empty> : <div className="card">
      <div className="card-body session-top">
        <SessionHeading session={session} closed={closed} remaining={remaining} />
        {closed && <Alert kind="info" title="Votação encerrada">O prazo para envio de votos foi encerrado.</Alert>}
      </div>
      <form onSubmit={submit} noValidate>
        <div className="card-body form-stack">
          {outcome && (outcome.kind === 'success'
            ? <Alert kind="success" title="Voto registrado">{outcome.message}{outcome.warning && <p className="vote-warning"><strong>Aviso:</strong> {outcome.warning}</p>}</Alert>
            : outcome.kind === 'rejected'
              ? <Alert kind="error" title="Voto rejeitado">{outcome.message}</Alert>
              : <Alert kind="error" title="Resultado não confirmado">{outcome.message} Não houve reenvio automático. Verifique a situação antes de tentar novamente.</Alert>)}
          <div><label htmlFor="voter">CPF do eleitor</label><input id="voter" className="voter-input" value={id} onChange={e => { setId(formatCpf(e.target.value)); setErrors(prev => ({ ...prev, id: undefined })); }} disabled={submitting || closed || unavailable} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" aria-invalid={!!errors.id} aria-describedby="voter-help" /><p id="voter-help" className={errors.id ? 'error-text' : 'help'} role={errors.id ? 'alert' : undefined}>{errors.id || 'Informe os 11 dígitos do CPF. Cada CPF pode votar apenas uma vez.'}</p></div>
          <fieldset disabled={submitting || closed || unavailable}><legend>Selecione sua opção de voto</legend><div className="vote-options">{session.options.map(option => <label key={option.code} className={`vote-option ${selected === option.code ? 'selected' : ''} ${submitting || closed || unavailable ? 'disabled' : ''}`}><span className="vote-option-content"><input type="radio" name="option" value={option.code} checked={selected === option.code} onChange={() => { setSelected(option.code); setErrors(prev => ({ ...prev, option: undefined })); }} /><span className="code">{option.code}</span><span>{option.label}</span></span>{selected === option.code && <Check size={16} aria-hidden="true" />}</label>)}</div>{errors.option && <p className="error-text" role="alert">{errors.option}</p>}</fieldset>
        </div>
        <div className="card-footer"><p>Confira sua escolha antes de confirmar. O voto não pode ser alterado após o envio.</p><button className="button" type="submit" disabled={submitting || closed || unavailable}>{submitting ? 'Registrando voto...' : closed ? 'Votação encerrada' : 'Confirmar voto'}</button></div>
      </form>
    </div>}
  </>;
}
