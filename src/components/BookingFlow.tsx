'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import type { Dict, Lang } from '@/lib/i18n';

type SlotState = 'available' | 'full' | 'held' | 'closed';
type Slot = { id: string; startsAt: string; time: string; localDate: string; afterMidnight: boolean; priceCents: number; state: SlotState };
type Avail =
  | { status: 'ok' | 'locality_closed'; salesEnabled: boolean; vatRateBp: number; bookingMode?: 'request' | 'direct'; decisionDate?: string; locality: { slug: string; name: string; name_ca: string | null }; days: { serviceDate: string; slots: Slot[] }[] }
  | { status: 'not_found' };
type Upload = { id: string; key: string; thumb: string };
type Step = 'slot' | 'mode' | 'details' | 'personal' | 'review';
const STEPS: Step[] = ['slot', 'mode', 'details', 'personal', 'review'];

type Form = {
  adultName: string;
  email: string;
  phone: string;
  street: string;
  streetNumber: string;
  floorDoor: string;
  postalCode: string;
  accessNotes: string;
  coverageAck: boolean;
  childrenNames: string;
  positiveNotes: string;
  message: string;
  candies: boolean;
  handoverPoint: 'puerta' | 'portal' | 'calle' | 'otro';
  handoverNotes: string;
  giftCount: string;
  giftsAck: boolean;
  presenceAck: boolean;
  accessAck: boolean;
  termsAck: boolean;
};

const EMPTY: Form = {
  adultName: '', email: '', phone: '', street: '', streetNumber: '', floorDoor: '', postalCode: '', accessNotes: '', coverageAck: false,
  childrenNames: '', positiveNotes: '', message: '', candies: true, handoverPoint: 'puerta', handoverNotes: '', giftCount: '', giftsAck: false, presenceAck: false, accessAck: false, termsAck: false,
};

const DRAFT_KEY = 'pnc_draft_v1';
const f = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? `{${k}}`));

export function BookingFlow({ lang, t, localities }: { lang: Lang; t: Dict; localities: { slug: string; name: string; name_ca: string | null; active: boolean }[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [locality, setLocality] = useState<string>(sp.get('l') || '');
  const [slotId, setSlotId] = useState<string>(sp.get('t') || '');
  const [modality, setModality] = useState<'carta' | 'secreta' | ''>((sp.get('m') as 'carta' | 'secreta') || '');
  const [step, setStep] = useState<Step>(() => {
    const p = sp.get('paso') as Step | null;
    return p && STEPS.includes(p) ? p : 'slot';
  });
  const [avail, setAvail] = useState<Avail | null>(null);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [form, setForm] = useState<Form>(EMPTY);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [errors, setErrors] = useState<Partial<Record<keyof Form | 'uploads' | 'slot' | 'mode', string>>>({});
  const [banner, setBanner] = useState<{ kind: 'error' | 'warn' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const attemptKey = useRef<string>('');
  /** Ya se envió una vez con esta clave: el turno puede estar ocupado por nuestra propia pre-reserva. */
  const sent = useRef(false);
  // Otro turno es otro intento: clave nueva y comprobación previa de nuevo.
  useEffect(() => {
    sent.current = false;
    attemptKey.current = '';
  }, [slotId]);
  const [hydrated, setHydrated] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // ---------- borrador local (sobrevive al cambio de idioma y a la vuelta de Checkout). Nunca se guarda la carta en claro fuera de la sesión del navegador.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        setForm({ ...EMPTY, ...d.form });
        setUploads(d.uploads || []);
        if (!sp.get('l') && d.locality) setLocality(d.locality);
        if (!sp.get('t') && d.slotId) setSlotId(d.slotId);
        if (!sp.get('m') && d.modality) setModality(d.modality);
      }
    } catch {}
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ form, uploads, locality, slotId, modality }));
    } catch {}
  }, [hydrated, form, uploads, locality, slotId, modality]);

  // ---------- URL como fuente compartida entre idiomas
  useEffect(() => {
    const p = new URLSearchParams();
    if (locality) p.set('l', locality);
    if (slotId) p.set('t', slotId);
    if (modality) p.set('m', modality);
    if (step !== 'slot') p.set('paso', step);
    const qs = p.toString();
    // History API nativa: actualiza la URL al instante sin volver a pedir la página al servidor.
    const url = `/${lang}/reservar${qs ? `?${qs}` : ''}`;
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null, '', url);
  }, [locality, slotId, modality, step, lang]);

  const load = useCallback(
    async (slug: string, quiet = false) => {
      if (!slug) return null;
      if (!quiet) setLoadState('loading');
      try {
        const r = await fetch(`/api/availability/${encodeURIComponent(slug)}`, { cache: 'no-store' });
        if (r.status === 404) {
          setAvail({ status: 'not_found' });
          setLoadState('idle');
          return null;
        }
        if (!r.ok) throw new Error();
        const j = (await r.json()) as Avail;
        setAvail(j);
        setLoadState('idle');
        return j;
      } catch {
        setLoadState('error');
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    if (locality) load(locality);
  }, [locality, load]);

  // Actualiza al volver a la pestaña
  useEffect(() => {
    const on = () => document.visibilityState === 'visible' && locality && load(locality, true);
    document.addEventListener('visibilitychange', on);
    window.addEventListener('pageshow', on);
    return () => {
      document.removeEventListener('visibilitychange', on);
      window.removeEventListener('pageshow', on);
    };
  }, [locality, load]);

  const allSlots = useMemo(() => (avail && avail.status !== 'not_found' ? avail.days.flatMap((d) => d.slots) : []), [avail]);
  const selected = allSlots.find((s) => s.id === slotId) || null;
  const locData = localities.find((l) => l.slug === locality);
  const locName = locData ? (lang === 'ca' && locData.name_ca ? locData.name_ca : locData.name) : '';
  const eur = (c: number) => new Intl.NumberFormat(lang === 'ca' ? 'ca-ES' : 'es-ES', { style: 'currency', currency: 'EUR' }).format(c / 100);

  // Si el turno conservado (otro idioma, vuelta atrás) ya no está disponible, se avisa y se limpia.
  useEffect(() => {
    if (!avail || avail.status === 'not_found' || !slotId) return;
    const s = allSlots.find((x) => x.id === slotId);
    if (!s || s.state !== 'available') {
      setSlotId('');
      setStep('slot');
      setBanner({ kind: 'warn', text: t.calendar.slotGone });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avail]);

  // Lleva el foco al título al cambiar de paso (no en la carga inicial), para lectores de pantalla y teclado.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((p) => ({ ...p, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  // ---------- validación en cliente (el servidor repite todas las comprobaciones)
  function validate(which: Step) {
    const e: typeof errors = {};
    if (which === 'details') {
      if (form.adultName.trim().length < 3) e.adultName = t.form.required;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = t.form.invalidEmail;
      if (!/^(\+34|0034)?[6789]\d{8}$/.test(form.phone.replace(/[\s.-]/g, ''))) e.phone = t.form.invalidPhone;
      if (!form.street.trim()) e.street = t.form.required;
      if (!form.streetNumber.trim()) e.streetNumber = t.form.required;
      if (!/^\d{5}$/.test(form.postalCode.trim())) e.postalCode = t.form.required;
      if (!form.coverageAck) e.coverageAck = t.form.required;
    }
    if (which === 'personal') {
      if (modality === 'carta' && !form.childrenNames.trim()) e.childrenNames = t.form.nameNeeded;
      if (!form.giftsAck) e.giftsAck = t.form.required;
      if (form.handoverPoint === 'otro' && !form.handoverNotes.trim()) e.handoverNotes = t.form.required;
      if (form.giftCount && !/^\d{1,2}$/.test(form.giftCount.trim())) e.giftCount = t.form.required;
      if (!form.presenceAck) e.presenceAck = t.form.required;
      if (modality === 'secreta' && !form.accessAck) e.accessAck = t.form.required;
    }
    if (which === 'review' && !form.termsAck) e.termsAck = t.form.required;
    setErrors(e);
    if (Object.keys(e).length) {
      setBanner({ kind: 'error', text: t.errors.validation });
      requestAnimationFrame(() => (document.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus());
      return false;
    }
    setBanner(null);
    return true;
  }

  function go(next: Step) {
    setBanner((b) => (b?.kind === 'warn' ? b : null));
    if (next === 'review' && !sent.current) attemptKey.current = crypto.randomUUID() + '-' + Date.now().toString(36);
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  // ---------- carta
  async function addFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (uploads.length + list.length > 3) {
      setErrors((e) => ({ ...e, uploads: t.errors.upload_count }));
      return;
    }
    setUploading(true);
    setErrors((e) => ({ ...e, uploads: undefined }));
    for (const file of list) {
      if (file.size > 12 * 1024 * 1024) {
        setErrors((e) => ({ ...e, uploads: t.errors.upload_size }));
        continue;
      }
      const fd = new FormData();
      fd.append('file', file);
      try {
        const r = await fetch('/api/uploads', { method: 'POST', body: fd });
        const j = await r.json();
        if (!r.ok) {
          setErrors((e) => ({ ...e, uploads: (t.errors as Record<string, string>)[j.error] || t.errors.generic }));
          continue;
        }
        setUploads((u) => [...u, { id: j.id, key: j.key, thumb: j.thumb }]);
      } catch {
        setErrors((e) => ({ ...e, uploads: t.errors.generic }));
      }
    }
    setUploading(false);
  }

  async function removeUpload(u: Upload) {
    setUploads((list) => list.filter((x) => x.id !== u.id));
    await fetch(`/api/uploads/${u.id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: u.key }) }).catch(() => {});
  }

  const replaceTarget = useRef<Upload | null>(null);
  const attachInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files?.length) return;
    if (replaceTarget.current) {
      await removeUpload(replaceTarget.current);
      replaceTarget.current = null;
    }
    await addFiles(files);
    e.target.value = '';
  }

  // ---------- reservar y pagar
  async function pay() {
    if (!validate('review') || !selected || !modality) return;
    // Tras recargar (p. ej., cambio de idioma en la revisión) se crea la clave del intento aquí.
    if (!attemptKey.current) attemptKey.current = crypto.randomUUID() + '-' + Date.now().toString(36);
    setBusy(true);
    setBanner(null);
    // Comprobación previa de disponibilidad, solo en el primer envío. En un reintento el turno puede figurar
    // ocupado por nuestra propia pre-reserva: el servidor reconoce la clave del intento y devuelve la misma.
    if (!sent.current) {
      const fresh = await load(locality, true);
      const still = fresh && fresh.status !== 'not_found' ? fresh.days.flatMap((d) => d.slots).find((s) => s.id === slotId) : null;
      if (!still || still.state !== 'available') {
        setBusy(false);
        setSlotId('');
        setStep('slot');
        setBanner({ kind: 'warn', text: t.calendar.slotGone });
        return;
      }
    }
    const payload = JSON.stringify({
      ...form,
      slotId,
      modality,
      lang,
      attemptKey: attemptKey.current,
      uploads: modality === 'carta' ? uploads.map(({ id, key }) => ({ id, key })) : [],
      giftCount: form.giftCount.trim() ? Number(form.giftCount) : null,
    });
    // Si la respuesta no llega (corte de red, servidor lento), se reintenta solo con la misma clave: nunca duplica.
    const send = async () => {
      sent.current = true;
      const r = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload });
      const j = await r.json().catch(() => null);
      if (!j || (r.status >= 500 && !j.token)) throw new Error('respuesta');
      return j;
    };
    try {
      let j;
      try {
        j = await send();
      } catch {
        await new Promise((res) => setTimeout(res, 1500));
        j = await send();
      }
      if (j.checkoutUrl) {
        window.location.assign(j.checkoutUrl);
        return;
      }
      if (j.token && j.status && j.status !== 'pending') {
        router.push(`/${lang}/reserva/${j.token}`);
        return;
      }
      setBusy(false);
      if (j.error === 'slot_unavailable' || j.error === 'slot_closed' || j.error === 'slot_past' || j.error === 'sales_closed') {
        setSlotId('');
        setStep('slot');
        load(locality, true);
        setBanner({ kind: 'warn', text: (t.errors as Record<string, string>)[j.error] });
        return;
      }
      if (j.error === 'coverage' || j.error === 'validation') {
        const fe: typeof errors = {};
        for (const d of j.details || []) {
          const k = String(d.path).split('.')[0] as keyof Form;
          fe[k] = d.message === 'postal' ? f(t.form.invalidPostal, { locality: locName }) : d.message === 'excluded' ? f(t.form.excludedAddress, { locality: locName }) : t.form.required;
        }
        setErrors(fe);
        setStep(fe.postalCode || fe.street || fe.adultName || fe.email || fe.phone ? 'details' : 'personal');
        setBanner({ kind: 'error', text: j.error === 'coverage' ? t.errors.coverage : t.errors.validation });
        return;
      }
      setBanner({ kind: 'error', text: (t.errors as Record<string, string>)[j.error] || t.errors.generic });
    } catch {
      setBusy(false);
      setBanner({ kind: 'error', text: t.errors.generic });
    }
  }

  const stepLabels: Record<Step, string> = { slot: t.form.stepSlot, mode: t.form.stepMode, details: t.form.stepDetails, personal: t.form.stepPersonal, review: t.form.stepReview };
  const idx = STEPS.indexOf(step);
  const fieldErr = (k: keyof typeof errors) => (errors[k] ? <span className="err" id={`err-${String(k)}`}>{errors[k]}</span> : null);
  const inputProps = (k: keyof Form, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => ({
    id: `f-${k}`,
    name: k,
    value: form[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as never),
    'aria-invalid': errors[k] ? true : undefined,
    'aria-describedby': errors[k] ? `err-${k}` : undefined,
    'aria-label': undefined,
    ...extra,
    title: undefined,
    placeholder: undefined,
    'data-label': label,
  });

  const vatRate = avail && avail.status !== 'not_found' ? avail.vatRateBp : 2100;
  // Modo pre-reserva: no se cobra al reservar. Por defecto se asume este modo si la API aún no lo indica.
  const requestMode = !avail || avail.status === 'not_found' || avail.bookingMode !== 'direct';
  const decisionText = (() => {
    const iso = (avail && avail.status !== 'not_found' && avail.decisionDate) || '2026-12-18';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(lang === 'ca' ? 'ca-ES' : 'es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  })();
  const split = (c: number) => {
    const base = Math.round((c * 10000) / (10000 + vatRate));
    return { base, vat: c - base };
  };
  const rateLabel = new Intl.NumberFormat(lang === 'ca' ? 'ca-ES' : 'es-ES', { maximumFractionDigits: 2 }).format(vatRate / 100) + ' %';
  const slotLabel = (s: Slot) => `${locName} · ${s.time}${s.afterMidnight ? (lang === 'ca' ? ' (ja del 25)' : ' (ya del 25)') : ''}`;

  return (
    <div className="booking wrap">
      <h1 ref={headingRef} tabIndex={-1}>
        {step === 'slot' ? t.calendar.title : stepLabels[step]}
      </h1>
      <ol className="stepper" aria-label={lang === 'ca' ? 'Passos de la reserva' : 'Pasos de la reserva'}>
        {STEPS.map((s, i) => (
          <li key={s} aria-current={s === step ? 'step' : undefined} className={i < idx ? 'done' : undefined}>
            {stepLabels[s]}
          </li>
        ))}
      </ol>

      <div aria-live="polite">{banner && <p className={`notice notice-${banner.kind === 'error' ? 'error' : banner.kind === 'warn' ? 'warn' : 'ok'}`} role={banner.kind === 'error' ? 'alert' : 'status'}>{banner.text}</p>}</div>

      {/* ------------------------------------------------ 1. localidad y turno */}
      {step === 'slot' && (
        <section className="panel" aria-labelledby="loc-title">
          <h2 id="loc-title" style={{ fontSize: '1.4rem' }}>{t.calendar.chooseLocality}</h2>
          <div className="loc-tabs" role="group" aria-labelledby="loc-title">
            {localities.map((l) => (
              <button
                key={l.slug}
                type="button"
                aria-pressed={locality === l.slug}
                onClick={() => {
                  if (l.slug !== locality) {
                    setSlotId('');
                    setAvail(null);
                  }
                  setBanner(null);
                  setLocality(l.slug);
                }}
              >
                {lang === 'ca' && l.name_ca ? l.name_ca : l.name}
              </button>
            ))}
          </div>

          {locality && (
            <>
              <ul className="legend" aria-label={t.calendar.legendTitle}>
                <li><span className="dot dot-available" aria-hidden="true" />{t.calendar.status.available}</li>
                <li><span className="dot dot-full" aria-hidden="true" />{t.calendar.status.full}</li>
                <li><span className="dot dot-held" aria-hidden="true" />{t.calendar.status.held}</li>
                <li><span className="dot dot-closed" aria-hidden="true" />{t.calendar.status.closed}</li>
              </ul>
              <p className="legend-note">{t.price.note}</p>
              {loadState === 'loading' && <p role="status">{t.calendar.loading}</p>}
              {loadState === 'error' && (
                <div className="notice notice-error" role="alert">
                  {t.calendar.loadError}{' '}
                  <button className="btn-link" type="button" onClick={() => load(locality)}>
                    {t.calendar.retry}
                  </button>
                </div>
              )}
              {avail && avail.status === 'locality_closed' && <p className="notice notice-info">{t.calendar.localityClosed}</p>}
              {avail && avail.status === 'ok' && !avail.salesEnabled && <p className="notice notice-info">{t.calendar.salesClosed}</p>}
              {avail && avail.status === 'ok' && avail.salesEnabled && allSlots.length > 0 && !allSlots.some((s) => s.state === 'available') && (
                <p className="notice notice-warn">{t.calendar.noneAvailable}</p>
              )}
              {avail && avail.status !== 'not_found' && loadState !== 'error' &&
                avail.days.map((d) => {
                  const before = d.slots.filter((s) => !s.afterMidnight);
                  const after = d.slots.filter((s) => s.afterMidnight);
                  const renderSlots = (list: Slot[]) => (
                    <ul className="slots">
                      {list.map((s) => {
                        const status = t.calendar.status[s.state];
                        const pressed = s.id === slotId;
                        const label = f(t.calendar.slotAria, { time: s.time, status: pressed ? t.calendar.selected : status, price: `${eur(s.priceCents)} ${t.calendar.vatIncluded}` });
                        return (
                          <li key={s.id}>
                            <button
                              type="button"
                              className={`slot slot-${s.state}`}
                              aria-pressed={s.state === 'available' ? pressed : undefined}
                              aria-disabled={s.state !== 'available' ? true : undefined}
                              aria-label={label}
                              data-slot-time={s.time}
                              data-state={s.state}
                              onClick={() => {
                                if (s.state !== 'available') return;
                                setSlotId(s.id);
                                setBanner(null);
                              }}
                            >
                              <span className="t">{s.time}</span>
                              <span className="p">{eur(s.priceCents)}</span>
                              <span className="s">{pressed ? t.calendar.selected : status}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  );
                  return (
                    <div key={d.serviceDate}>
                      <p className="night-label">{t.calendar.night}</p>
                      {renderSlots(before)}
                      {after.length > 0 && (
                        <div className="midnight">
                          <p className="night-label">{t.calendar.afterMidnight}</p>
                          {renderSlots(after)}
                        </div>
                      )}
                    </div>
                  );
                })}
            </>
          )}
          {selected && (
            <div className="selected-bar" style={{ marginTop: '1.2rem' }}>
              <div>
                <strong>{slotLabel(selected)}</strong>
                <small>{eur(selected.priceCents)} · {t.calendar.vatIncluded}</small>
              </div>
              <button className="btn btn-primary" type="button" onClick={() => go('mode')}>
                {t.form.continue}
              </button>
            </div>
          )}
        </section>
      )}

      {/* ------------------------------------------------ resumen persistente */}
      {step !== 'slot' && selected && (
        <p className="price-pill" style={{ marginBottom: '1rem' }}>
          <span>{slotLabel(selected)}</span>
          <span>· {eur(selected.priceCents)} {t.calendar.vatIncluded}</span>
        </p>
      )}

      {/* ------------------------------------------------ 2. modalidad */}
      {step === 'mode' && (
        <section className="panel" aria-labelledby="mode-q">
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend id="mode-q" style={{ fontWeight: 700, fontSize: '1.2rem', marginBottom: '.8rem' }}>{t.form.chooseMode}</legend>
            <div className="choice-grid">
              {(['carta', 'secreta'] as const).map((m) => (
                <label className="choice" key={m}>
                  <input type="radio" name="modality" value={m} checked={modality === m} onChange={() => setModality(m)} />
                  <strong>{t.modes[m].name}</strong>
                  <span>{t.modes[m].scene}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flow-actions">
            <button className="btn-link" type="button" onClick={() => go('slot')}>{t.form.back}</button>
            <button className="btn btn-red" type="button" disabled={!modality} onClick={() => modality && go('details')}>
              {t.form.continue}
            </button>
          </div>
        </section>
      )}

      {/* ------------------------------------------------ 3. datos y domicilio */}
      {step === 'details' && (
        <form
          className="panel"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (validate('details')) go('personal');
          }}
        >
          <h2 style={{ fontSize: '1.3rem' }}>{t.form.adultTitle}</h2>
          <div className="field">
            <label htmlFor="f-adultName">{t.form.adultName}</label>
            <input type="text" autoComplete="name" {...inputProps('adultName', t.form.adultName)} />
            {fieldErr('adultName')}
          </div>
          <div className="row row-2">
            <div className="field">
              <label htmlFor="f-email">{t.form.email}</label>
              <input type="email" inputMode="email" autoComplete="email" {...inputProps('email', t.form.email)} />
              {fieldErr('email')}
            </div>
            <div className="field">
              <label htmlFor="f-phone">{t.form.phone}</label>
              <input type="tel" inputMode="tel" autoComplete="tel" {...inputProps('phone', t.form.phone)} />
              {fieldErr('phone')}
            </div>
          </div>
          <h2 style={{ fontSize: '1.3rem', marginTop: '1rem' }}>{t.form.addressTitle}</h2>
          <div className="row row-3">
            <div className="field">
              <label htmlFor="f-street">{t.form.street}</label>
              <input type="text" autoComplete="address-line1" {...inputProps('street', t.form.street)} />
              {fieldErr('street')}
            </div>
            <div className="field">
              <label htmlFor="f-streetNumber">{t.form.number}</label>
              <input type="text" {...inputProps('streetNumber', t.form.number)} />
              {fieldErr('streetNumber')}
            </div>
          </div>
          <div className="row row-2">
            <div className="field">
              <label htmlFor="f-floorDoor">{t.form.floorDoor}</label>
              <input type="text" autoComplete="address-line2" {...inputProps('floorDoor', t.form.floorDoor)} />
            </div>
            <div className="field">
              <label htmlFor="f-postalCode">{t.form.postalCode}</label>
              <input type="text" inputMode="numeric" autoComplete="postal-code" maxLength={5} {...inputProps('postalCode', t.form.postalCode)} />
              {fieldErr('postalCode')}
            </div>
          </div>
          <div className="field">
            <label htmlFor="f-municipality">{t.form.municipality}</label>
            <input id="f-municipality" type="text" value={locName} readOnly />
          </div>
          <div className="field">
            <label htmlFor="f-accessNotes">{modality === 'secreta' ? t.form.accessNotesSecreta : t.form.accessNotes}</label>
            <textarea id="f-accessNotes" value={form.accessNotes} maxLength={600} onChange={(e) => set('accessNotes', e.target.value)} aria-describedby="h-access" />
            <span className="hint" id="h-access">{t.form.accessNotesHint}</span>
          </div>
          <label className="check">
            <input type="checkbox" checked={form.coverageAck} onChange={(e) => set('coverageAck', e.target.checked)} aria-invalid={errors.coverageAck ? true : undefined} />
            <span>{f(t.form.coverageAck, { locality: locName })}</span>
          </label>
          {fieldErr('coverageAck')}
          <div className="flow-actions">
            <button className="btn-link" type="button" onClick={() => go('mode')}>{t.form.back}</button>
            <button className="btn btn-red" type="submit">{t.form.continue}</button>
          </div>
        </form>
      )}

      {/* ------------------------------------------------ 4. personalización */}
      {step === 'personal' && (
        <form
          className="panel"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (validate('personal')) go('review');
          }}
        >
          <h2 style={{ fontSize: '1.3rem' }}>{modality === 'carta' ? t.form.personalTitleCarta : t.form.personalTitleSecreta}</h2>
          {modality === 'carta' ? (
            <>
              <div className="field">
                <label htmlFor="f-childrenNames">{t.form.childrenNames}</label>
                <input type="text" {...inputProps('childrenNames', t.form.childrenNames)} aria-describedby="h-names" />
                <span className="hint" id="h-names">{t.form.childrenNamesHint}</span>
                {fieldErr('childrenNames')}
              </div>
              <div className="field">
                <label htmlFor="f-positiveNotes">{t.form.positiveNotes}</label>
                <textarea id="f-positiveNotes" value={form.positiveNotes} maxLength={800} onChange={(e) => set('positiveNotes', e.target.value)} aria-describedby="h-pos" />
                <span className="hint" id="h-pos">{t.form.positiveNotesHint}</span>
              </div>
              <div className="field">
                <label htmlFor="f-message">{t.form.message}</label>
                <textarea id="f-message" value={form.message} maxLength={4000} onChange={(e) => set('message', e.target.value)} aria-describedby="h-msg" />
                <span className="hint" id="h-msg">{t.form.messageHint}</span>
              </div>
              <div className="field">
                <span className="lbl" id="letter-lbl">{t.form.letterTitle}</span>
                <div
                  className={`dropzone${drag ? ' drag' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
                  }}
                  aria-labelledby="letter-lbl"
                >
                  <p style={{ margin: 0 }}>{t.form.letterDrop}</p>
                  <div className="btns">
                    <button type="button" className="btn btn-ghost" onClick={() => cameraInput.current?.click()} disabled={uploading || uploads.length >= 3}>
                      {t.form.letterTakePhoto}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => attachInput.current?.click()} disabled={uploading || uploads.length >= 3}>
                      {t.form.letterAttach}
                    </button>
                  </div>
                  <input ref={cameraInput} data-testid="letter-camera" type="file" accept="image/*" capture="environment" hidden onChange={onPick} />
                  <input ref={attachInput} data-testid="letter-file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple hidden onChange={onPick} />
                  {uploading && <p role="status">{t.form.letterUploading}</p>}
                </div>
                <span className="hint">{t.form.letterHelp}</span>
                {fieldErr('uploads')}
                {uploads.length > 0 && (
                  <ul className="thumbs">
                    {uploads.map((u, i) => (
                      <li key={u.id}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u.thumb} alt={f(t.form.letterPreviewAlt, { n: i + 1 })} />
                        <div className="acts">
                          <button
                            type="button"
                            className="btn-link"
                            onClick={() => {
                              replaceTarget.current = u;
                              attachInput.current?.click();
                            }}
                          >
                            {t.form.letterReplace}
                          </button>
                          <button type="button" className="btn-link" onClick={() => removeUpload(u)}>
                            {t.form.letterRemove}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : (
            <p className="notice notice-info">{t.form.secretaInfo}</p>
          )}
          <fieldset className="handover" style={{ border: 0, padding: 0, margin: '1.2rem 0 .5rem' }}>
            <legend style={{ fontWeight: 700, fontSize: '1.15rem', marginBottom: '.3rem' }}>{t.form.handoverTitle}</legend>
            <p className="hint" style={{ margin: '0 0 .7rem' }}>{t.form.handoverIntro}</p>
            <div className="choice-grid">
              {(['puerta', 'portal', 'calle', 'otro'] as const).map((p) => (
                <label className="choice" key={p}>
                  <input type="radio" name="handoverPoint" value={p} checked={form.handoverPoint === p} onChange={() => set('handoverPoint', p)} />
                  <strong>{t.form.handoverPoint[p]}</strong>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor="f-handoverNotes">{t.form.handoverNotes}</label>
            <input type="text" {...inputProps('handoverNotes', t.form.handoverNotes)} maxLength={300} aria-describedby="h-hand" />
            <span className="hint" id="h-hand">{t.form.handoverNotesHint}</span>
            {fieldErr('handoverNotes')}
          </div>
          <div className="field" style={{ maxWidth: 260 }}>
            <label htmlFor="f-giftCount">{t.form.giftCount}</label>
            <input type="text" inputMode="numeric" maxLength={2} {...inputProps('giftCount', t.form.giftCount)} aria-describedby="h-count" />
            <span className="hint" id="h-count">{t.form.giftCountHint}</span>
            {fieldErr('giftCount')}
          </div>
          <label className="check">
            <input type="checkbox" checked={form.giftsAck} onChange={(e) => set('giftsAck', e.target.checked)} aria-invalid={errors.giftsAck ? true : undefined} />
            <span>{t.form.giftsAck}</span>
          </label>
          {fieldErr('giftsAck')}
          <label className="check">
            <input type="checkbox" checked={form.presenceAck} onChange={(e) => set('presenceAck', e.target.checked)} aria-invalid={errors.presenceAck ? true : undefined} />
            <span>{t.form.presenceAck}</span>
          </label>
          {fieldErr('presenceAck')}
          {modality === 'secreta' && (
            <>
              <label className="check">
                <input type="checkbox" checked={form.accessAck} onChange={(e) => set('accessAck', e.target.checked)} aria-invalid={errors.accessAck ? true : undefined} />
                <span>{t.form.secretaAccessAck}</span>
              </label>
              {fieldErr('accessAck')}
            </>
          )}
          <label className="check">
            <input type="checkbox" checked={!form.candies} onChange={(e) => set('candies', !e.target.checked)} />
            <span>{t.form.noCandies}</span>
          </label>
          <div className="flow-actions">
            <button className="btn-link" type="button" onClick={() => go('details')}>{t.form.back}</button>
            <button className="btn btn-red" type="submit" disabled={uploading}>{t.form.continue}</button>
          </div>
        </form>
      )}

      {/* ------------------------------------------------ 5. revisión y pago */}
      {step === 'review' && selected && modality && (
        <section className="panel" aria-labelledby="rev-title">
          <h2 id="rev-title" style={{ fontSize: '1.3rem' }}>{t.form.reviewTitle}</h2>
          <table className="summary">
            <tbody>
              <tr>
                <th scope="row">{t.form.reviewSlot}</th>
                <td>
                  {slotLabel(selected)} <button className="btn-link" type="button" onClick={() => go('slot')}>{t.form.edit}</button>
                </td>
              </tr>
              <tr>
                <th scope="row">{t.form.reviewMode}</th>
                <td>
                  {t.modes[modality].name} <button className="btn-link" type="button" onClick={() => go('mode')}>{t.form.edit}</button>
                </td>
              </tr>
              <tr>
                <th scope="row">{t.form.reviewAddress}</th>
                <td>
                  {form.street} {form.streetNumber}
                  {form.floorDoor ? `, ${form.floorDoor}` : ''}, {form.postalCode} {locName}{' '}
                  <button className="btn-link" type="button" onClick={() => go('details')}>{t.form.edit}</button>
                </td>
              </tr>
              <tr>
                <th scope="row">{t.form.reviewContact}</th>
                <td>
                  {form.adultName} · {form.email} · {form.phone}
                </td>
              </tr>
              <tr>
                <th scope="row">{t.form.reviewHandover}</th>
                <td>
                  {t.form.handoverPoint[form.handoverPoint]}
                  {form.giftCount ? ` · ${form.giftCount}` : ''}
                  {form.handoverNotes ? ` · ${form.handoverNotes}` : ''}{' '}
                  <button className="btn-link" type="button" onClick={() => go('personal')}>{t.form.edit}</button>
                </td>
              </tr>
              {modality === 'carta' && (
                <tr>
                  <th scope="row">{t.form.stepPersonal}</th>
                  <td>
                    {form.childrenNames}
                    {uploads.length > 0 && ` · ${f(t.form.reviewLetter, { n: uploads.length })}`}{' '}
                    <button className="btn-link" type="button" onClick={() => go('personal')}>{t.form.edit}</button>
                  </td>
                </tr>
              )}
              <tr className="total">
                <th scope="row">{t.form.reviewTotal}</th>
                <td>
                  <span data-testid="review-total">{eur(selected.priceCents)}</span>
                  <div className="fine" style={{ fontWeight: 400 }}>
                    {t.calendar.vatIncluded} · {f(t.form.reviewVatBreakdown, { base: eur(split(selected.priceCents).base), rate: rateLabel, vat: eur(split(selected.priceCents).vat) })}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <label className="check" style={{ marginTop: '1rem' }}>
            <input type="checkbox" checked={form.termsAck} onChange={(e) => set('termsAck', e.target.checked)} aria-invalid={errors.termsAck ? true : undefined} />
            <span>
              {t.form.termsAck.split(/(\{terms\}|\{privacy\})/).map((part, i) =>
                part === '{terms}' ? (
                  <Link key={i} href={`/${lang}/legal/condiciones`} target="_blank">{t.form.termsLink}</Link>
                ) : part === '{privacy}' ? (
                  <Link key={i} href={`/${lang}/legal/privacidad`} target="_blank">{t.form.privacyLink}</Link>
                ) : (
                  <span key={i}>{part}</span>
                ),
              )}
            </span>
          </label>
          {fieldErr('termsAck')}
          <p className="fine">{requestMode ? f(t.form.requestNote, { decision: decisionText }) : t.form.holdNote}</p>
          <div className="flow-actions">
            <button className="btn-link" type="button" onClick={() => go('personal')} disabled={busy}>{t.form.back}</button>
            <button className="btn btn-red btn-lg" type="button" onClick={pay} disabled={busy} aria-busy={busy}>
              {requestMode ? (busy ? t.form.requesting : t.form.request) : busy ? t.form.paying : `${t.form.pay} · ${eur(selected.priceCents)}`}
            </button>
          </div>
        </section>
      )}
      {step !== 'slot' && !selected && avail && (
        <p className="notice notice-warn">
          {t.calendar.slotGone}{' '}
          <button className="btn-link" type="button" onClick={() => go('slot')}>{t.form.edit}</button>
        </p>
      )}
    </div>
  );
}
