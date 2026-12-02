import type { Lang } from './i18n';
import type { Issuer } from './settings';

/** Borradores legales para validación por Praetoria Tecnológica S.L. Los datos pendientes se muestran como tales, nunca inventados. */
export type LegalDoc = { title: string; sections: { h: string; p: string[] }[] };

const pend = (v: string, lang: Lang) => v || (lang === 'ca' ? '[pendent de validació]' : '[pendiente de validación]');

export function legalDoc(doc: string, lang: Lang, i: Issuer): LegalDoc | null {
  const id = `${i.legal_name}, NIF ${pend(i.nif, lang)}, ${i.address_line}${i.postal_code ? `, ${i.postal_code} ${i.city}` : ''}. ${i.registry}.`;
  const contact = `${pend(i.email, lang)} · ${pend(i.phone, lang)}`;
  const es: Record<string, LegalDoc> = {
    'aviso-legal': {
      title: 'Aviso legal',
      sections: [
        { h: 'Titular del sitio', p: [`Este sitio y el servicio «${i.trade_name}» son de ${id}`, `Contacto: ${contact}.`] },
        { h: 'Objeto', p: ['Información y contratación online de visitas de Papá Noel a domicilio la noche del 24 de diciembre en las localidades indicadas.'] },
        { h: 'Imágenes', p: ['Las fotografías son escenas ilustrativas con licencia de Pexels. No muestran al equipo ni a clientes reales.'] },
        { h: 'Legislación', p: ['Ley 34/2002 de servicios de la sociedad de la información y de comercio electrónico (LSSI) y normativa de consumidores y usuarios.'] },
      ],
    },
    privacidad: {
      title: 'Política de privacidad',
      sections: [
        { h: 'Responsable', p: [id, `Contacto para protección de datos: ${contact}.`] },
        { h: 'Qué datos tratamos y para qué', p: [
          'Datos de la persona adulta (nombre, email, móvil) y domicilio de la visita: para gestionar la reserva, coordinar la entrega de los regalos el día de la visita (aviso por WhatsApp o llamada al móvil indicado) y prestar el servicio.',
          'Nombre de pila de los niños, mensaje y foto de la carta (solo en la visita de la carta): para personalizar la visita. Solo los ve el personal autorizado y la persona asignada a esa visita. Quitamos los metadatos de las imágenes.',
          'Datos fiscales, solo si se pide factura completa, guardados aparte del domicilio de la visita.',
          'No se envían a Stripe ni a herramientas de analítica los nombres de menores, la carta, la dirección ni enlaces a archivos.',
        ] },
        { h: 'Base jurídica', p: ['Ejecución del contrato (art. 6.1.b RGPD) y cumplimiento de obligaciones legales de facturación (art. 6.1.c RGPD).'] },
        { h: 'Plazos de conservación', p: [
          'Cartas, nombres y domicilio de reservas no pagadas: se borran a los 7 días [plazo pendiente de validación].',
          'Cartas y personalización de visitas realizadas: [plazo pendiente de definir por el titular].',
          'Facturas y datos de facturación: el plazo legal aplicable.',
        ] },
        { h: 'Encargados de tratamiento', p: ['Stripe Payments Europe (pago con tarjeta), proveedor de alojamiento y base de datos, y proveedor de email [pendientes de confirmar].'] },
        { h: 'Derechos', p: [`Acceso, rectificación, supresión, oposición, limitación y portabilidad escribiendo a ${pend(i.email, 'es')}. Puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`] },
      ],
    },
    condiciones: {
      title: 'Condiciones de contratación y cancelación',
      sections: [
        { h: 'Prestador', p: [id] },
        { h: 'Servicio', p: [
          'Visita de una persona caracterizada de Papá Noel al domicilio indicado, en el turno de 15 minutos reservado la noche del 24 de diciembre de 2026.',
          'La visita de la carta incluye saludo por el nombre de pila, lectura de la carta o mensaje y entrega de los regalos. La visita secreta consiste en dejar los regalos sin interacción con los niños.',
          'Ambas incluyen el reparto de los regalos aportados por la familia y caramelos (salvo que se indique lo contrario). La familia entrega en mano los regalos envueltos y etiquetados el mismo día de la visita, en el punto de entrega indicado en la reserva, unos minutos antes de la hora reservada. No se recogen regalos con antelación.',
          'Una persona adulta debe estar presente durante toda la visita y coordina el acceso.',
        ] },
        { h: 'Precio y pago', p: ['El precio mostrado en cada turno es el precio final con IVA incluido. Se paga por adelantado con tarjeta a través de Stripe al pulsar «Reservar y pagar». El turno queda reservado durante 30 minutos mientras se completa el pago.'] },
        { h: 'Cancelación y devoluciones', p: [
          '[Política pendiente de definir y validar por Praetoria Tecnológica S.L.: plazos de cancelación gratuita, gastos y forma de devolución.]',
          'Derecho de desistimiento: revisar con el titular la aplicación de la excepción del art. 103.l) TRLGDCU para servicios de ocio con fecha determinada antes de publicar.',
          'Si cancelamos nosotros (por ejemplo, por falta de personal o causa de fuerza mayor), devolvemos el importe íntegro y emitimos factura rectificativa.',
        ] },
        { h: 'Factura', p: ['Tras el pago enviamos por email un enlace privado para descargar la factura en PDF. Puedes pedir factura completa con tus datos fiscales.'] },
        { h: 'Reclamaciones', p: [`Escríbenos a ${pend(i.email, 'es')}. Hay hojas de reclamaciones a tu disposición.`] },
      ],
    },
    cookies: {
      title: 'Cookies',
      sections: [
        { h: 'Cookies que usamos', p: [
          'pnc_lang: recuerda el idioma elegido (técnica, 1 año).',
          'pnc_staff: sesión del personal en el panel privado (técnica, 12 horas).',
          'Durante la reserva el navegador guarda un borrador del formulario en el almacenamiento de la sesión, que se borra al cerrar la pestaña o al confirmarse el pago.',
          'No usamos cookies de analítica ni de publicidad.',
        ] },
      ],
    },
  };

  const ca: Record<string, LegalDoc> = {
    'aviso-legal': {
      title: 'Avís legal',
      sections: [
        { h: 'Titular del lloc', p: [`Este lloc i el servei «${i.trade_name}» són de ${id}`, `Contacte: ${contact}.`] },
        { h: 'Objecte', p: ['Informació i contractació en línia de visites del Pare Noel a domicili la nit del 24 de desembre en les localitats indicades.'] },
        { h: 'Imatges', p: ['Les fotografies són escenes il·lustratives amb llicència de Pexels. No mostren l’equip ni clients reals.'] },
        { h: 'Legislació', p: ['Llei 34/2002 de serveis de la societat de la informació i de comerç electrònic (LSSI) i normativa de consumidors i usuaris.'] },
      ],
    },
    privacidad: {
      title: 'Política de privacitat',
      sections: [
        { h: 'Responsable', p: [id, `Contacte per a protecció de dades: ${contact}.`] },
        { h: 'Quines dades tractem i per a què', p: [
          'Dades de la persona adulta (nom, correu, mòbil) i domicili de la visita: per a gestionar la reserva, coordinar l’entrega dels regals el dia de la visita (avís per WhatsApp o telefonada al mòbil indicat) i prestar el servei.',
          'Nom de pila dels xiquets, missatge i foto de la carta (només en la visita de la carta): per a personalitzar la visita. Només els veu el personal autoritzat i la persona assignada a eixa visita. Llevem les metadades de les imatges.',
          'Dades fiscals, només si es demana factura completa, guardades a banda del domicili de la visita.',
          'No s’envien a Stripe ni a eines d’analítica els noms de menors, la carta, l’adreça ni enllaços a arxius.',
        ] },
        { h: 'Base jurídica', p: ['Execució del contracte (art. 6.1.b RGPD) i compliment d’obligacions legals de facturació (art. 6.1.c RGPD).'] },
        { h: 'Terminis de conservació', p: [
          'Cartes, noms i domicili de reserves no pagades: s’esborren als 7 dies [termini pendent de validació].',
          'Cartes i personalització de visites fetes: [termini pendent de definir pel titular].',
          'Factures i dades de facturació: el termini legal aplicable.',
        ] },
        { h: 'Encarregats del tractament', p: ['Stripe Payments Europe (pagament amb targeta), proveïdor d’allotjament i base de dades, i proveïdor de correu [pendents de confirmar].'] },
        { h: 'Drets', p: [`Accés, rectificació, supressió, oposició, limitació i portabilitat escrivint a ${pend(i.email, 'ca')}. Pots reclamar davant l’Agència Espanyola de Protecció de Dades (aepd.es).`] },
      ],
    },
    condiciones: {
      title: 'Condicions de contractació i cancel·lació',
      sections: [
        { h: 'Prestador', p: [id] },
        { h: 'Servei', p: [
          'Visita d’una persona caracteritzada de Pare Noel al domicili indicat, en el torn de 15 minuts reservat la nit del 24 de desembre de 2026.',
          'La visita de la carta inclou salutació pel nom de pila, lectura de la carta o missatge i entrega dels regals. La visita secreta consisteix a deixar els regals sense interacció amb els xiquets.',
          'Totes dues inclouen el repartiment dels regals aportats per la família i caramels (llevat que s’indique el contrari). La família entrega en mà els regals embolicats i etiquetats el mateix dia de la visita, en el punt d’entrega indicat en la reserva, uns minuts abans de l’hora reservada. No s’arrepleguen regals amb antelació.',
          'Una persona adulta ha d’estar present durant tota la visita i coordina l’accés.',
        ] },
        { h: 'Preu i pagament', p: ['El preu que es mostra en cada torn és el preu final amb IVA inclòs. Es paga per avançat amb targeta a través de Stripe en polsar «Reservar i pagar». El torn queda reservat durant 30 minuts mentre es completa el pagament.'] },
        { h: 'Cancel·lació i devolucions', p: [
          '[Política pendent de definir i validar per Praetoria Tecnológica S.L.: terminis de cancel·lació gratuïta, despeses i forma de devolució.]',
          'Dret de desistiment: revisar amb el titular l’aplicació de l’excepció de l’art. 103.l) TRLGDCU per a serveis d’oci amb data determinada abans de publicar.',
          'Si cancel·lem nosaltres (per exemple, per falta de personal o causa de força major), tornem l’import íntegre i emetem factura rectificativa.',
        ] },
        { h: 'Factura', p: ['Després del pagament enviem per correu un enllaç privat per a descarregar la factura en PDF. Pots demanar factura completa amb les teues dades fiscals.'] },
        { h: 'Reclamacions', p: [`Escriu-nos a ${pend(i.email, 'ca')}. Hi ha fulls de reclamació a la teua disposició.`] },
      ],
    },
    cookies: {
      title: 'Galetes',
      sections: [
        { h: 'Galetes que fem servir', p: [
          'pnc_lang: recorda l’idioma triat (tècnica, 1 any).',
          'pnc_staff: sessió del personal en el panell privat (tècnica, 12 hores).',
          'Durant la reserva el navegador guarda un esborrany del formulari en l’emmagatzematge de la sessió, que s’esborra en tancar la pestanya o en confirmar-se el pagament.',
          'No fem servir galetes d’analítica ni de publicitat.',
        ] },
      ],
    },
  };
  return (lang === 'ca' ? ca : es)[doc] || null;
}
