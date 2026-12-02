import type { Lang } from './i18n';

export type HandoverPoint = 'puerta' | 'portal' | 'calle' | 'otro';

const PLACE: Record<Lang, Record<HandoverPoint, string>> = {
  es: { puerta: 'en la puerta de casa', portal: 'en el portal', calle: 'en la calle, junto a la entrada', otro: 'en el punto que nos indicasteis' },
  ca: { puerta: 'a la porta de casa', portal: 'al portal', calle: 'al carrer, al costat de l’entrada', otro: 'en el punt que ens vau indicar' },
};

export const HANDOVER_LABEL_ES: Record<HandoverPoint, string> = {
  puerta: 'Puerta de casa',
  portal: 'Portal del edificio',
  calle: 'Calle, junto a la entrada',
  otro: 'Otro sitio',
};

/** Mensaje de aviso "estoy llegando" en el idioma de la reserva, para recoger los regalos en mano sin que lo vean los niños. */
export function arrivalMessage(lang: Lang, adultName: string, point: HandoverPoint) {
  const first = adultName.trim().split(/\s+/)[0];
  return lang === 'ca'
    ? `Hola, ${first}. El Pare Noel està arribant (uns 5 minuts). Vos esperem ${PLACE.ca[point]} per a arreplegar els regals sense que els xiquets ho vegen.`
    : `Hola, ${first}. Papá Noel está llegando (unos 5 minutos). Os esperamos ${PLACE.es[point]} para recoger los regalos sin que los peques lo vean.`;
}

/** Enlace de WhatsApp con el mensaje preparado. Móviles españoles de 9 cifras: se antepone el 34. */
export function whatsappLink(phone: string, text: string) {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0034')) digits = digits.slice(2);
  if (digits.length === 9) digits = '34' + digits;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Mensaje de WhatsApp para confirmar la pre-reserva en menos de 24 h, en el idioma de la reserva. */
export function requestConfirmMessage(lang: Lang, adultName: string, v: { time: string; locality: string; decision: string }) {
  const first = adultName.trim().split(/\s+/)[0];
  return lang === 'ca'
    ? `Hola, ${first}. Som de Papá Noel en Casa. Hem rebut la teua prereserva per al 24 de desembre a les ${v.time} a ${v.locality} i el torn queda reservat al teu nom. El ${v.decision} et passarem el pagament i la reserva quedarà confirmada. Fins llavors la pots anul·lar sense cost. Qualsevol dubte, per ací mateix. Gràcies!`
    : `Hola, ${first}. Somos de Papá Noel en Casa. Hemos recibido tu pre-reserva para el 24 de diciembre a las ${v.time} en ${v.locality} y el turno queda apartado a tu nombre. El ${v.decision} te pasaremos el pago y la reserva quedará confirmada. Hasta entonces puedes anularla sin coste. Cualquier duda, por aquí mismo. ¡Gracias!`;
}
