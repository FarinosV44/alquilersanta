/** IVA incluido: el total es el precio que ve la familia; la base y la cuota se derivan sin alterar el total. */
export function splitVat(totalCents: number, vatRateBp: number) {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new Error('importe inválido');
  const base = Math.round((totalCents * 10000) / (10000 + vatRateBp));
  return { totalCents, baseCents: base, vatCents: totalCents - base, vatRateBp };
}

export function formatEur(cents: number, lang: 'es' | 'ca' = 'es') {
  return new Intl.NumberFormat(lang === 'ca' ? 'ca-ES' : 'es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

export function formatRate(bp: number, lang: 'es' | 'ca' = 'es') {
  return new Intl.NumberFormat(lang === 'ca' ? 'ca-ES' : 'es-ES', { maximumFractionDigits: 2 }).format(bp / 100) + ' %';
}
