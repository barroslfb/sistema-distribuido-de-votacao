import { useRef, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { submitVote, type VoteResult } from '../api';
import { codes, type Code } from '../model';
import { Alert, PageIntro } from '../components/Shared';

export function Vote() {
  const [id, setId] = useState('');
  const [selected, setSelected] = useState<Code | ''>('');
  const [errors, setErrors] = useState<{ id?: string; option?: string }>({});
  const [outcome, setOutcome] = useState<VoteResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const next = {
      id: id.trim() ? undefined : 'Informe a identificação do eleitor.',
      option: selected ? undefined : 'Selecione uma opção de voto.',
    };
    setErrors(next);
    if (next.id || next.option || !selected) return;
    inFlight.current = true;
    setSubmitting(true);
    setOutcome(null);
    try {
      setOutcome(await submitVote(id.trim(), selected));
    } catch {
      setOutcome({ kind: 'unknown', message: 'Não foi possível confirmar se o voto foi registrado.' });
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return <>
    <PageIntro title="Sistema de Votação">Informe sua identificação de eleitor, selecione uma opção e confirme o envio do seu voto.</PageIntro>
    <div className="card">
      <div className="card-body session-top">
        <div className="session-heading"><div><p className="status">Sessão fixa do servidor</p><h2>Votação entrega1</h2></div></div>
        <Alert kind="info" title="Sobre esta votação">O servidor aceita as opções A, B e C, mas não fornece suas descrições nem o estado atual da sessão. O prazo é verificado pelo servidor no envio. A administração e a apuração disponíveis neste site são apenas simulações locais e não representam esta votação.</Alert>
      </div>
      <form onSubmit={submit} noValidate>
        <div className="card-body form-stack">
          {outcome && (outcome.kind === 'success'
            ? <Alert kind="success" title="Voto registrado">{outcome.message}{outcome.warning && <p className="vote-warning"><strong>Aviso:</strong> {outcome.warning}</p>}</Alert>
            : outcome.kind === 'rejected'
              ? <Alert kind="error" title="Voto rejeitado">{outcome.message}</Alert>
              : <Alert kind="error" title="Resultado não confirmado">{outcome.message} Não houve reenvio automático. Verifique a situação antes de tentar novamente.</Alert>)}
          <div><label htmlFor="voter">Identificação do eleitor</label><input id="voter" className="voter-input" value={id} onChange={e => { setId(e.target.value); setErrors(prev => ({ ...prev, id: undefined })); }} disabled={submitting} autoComplete="username" placeholder="Ex.: ana" aria-invalid={!!errors.id} aria-describedby="voter-help" /><p id="voter-help" className={errors.id ? 'error-text' : 'help'}>{errors.id || 'Informe seu login ou matrícula institucional. Cada eleitor pode votar apenas uma vez.'}</p></div>
          <fieldset disabled={submitting}><legend>Selecione sua opção de voto</legend><div className="vote-options">{codes.map(code => <label key={code} className={`vote-option ${selected === code ? 'selected' : ''} ${submitting ? 'disabled' : ''}`}><span className="vote-option-content"><input type="radio" name="option" value={code} checked={selected === code} onChange={() => { setSelected(code); setErrors(prev => ({ ...prev, option: undefined })); }} /><span className="code">{code}</span><span>Opção {code}</span></span>{selected === code && <Check size={16} aria-hidden="true" />}</label>)}</div>{errors.option && <p className="error-text" role="alert">{errors.option}</p>}</fieldset>
        </div>
        <div className="card-footer"><p>Confira sua escolha antes de confirmar. O voto não pode ser alterado após o envio.</p><button className="button" type="submit" disabled={submitting}>{submitting ? 'Registrando voto...' : 'Confirmar voto'}</button></div>
      </form>
    </div>
  </>;
}
