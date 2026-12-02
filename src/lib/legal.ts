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
          'La visita de la carta incluye saludo por el nombre de pila, lectura de la carta o mensaje y entrega de los regalos. En la visita secreta Papá Noel hace como que se cuela en casa para dejar los regalos bajo el árbol y los niños lo descubren por sorpresa; no incluye lectura de carta, y puede saludar a los niños o comerse las galletas que le dejen.',
          'Ambas incluyen el reparto de los regalos aportados por la familia y caramelos (salvo que se indique lo contrario). La familia entrega en mano los regalos envueltos y etiquetados el mismo día de la visita, en el punto de entrega indicado en la reserva, unos minutos antes de la hora reservada. No se recogen regalos con antelación.',
          'Una persona adulta debe estar presente durante toda la visita y coordina el acceso.',
        ] },
        { h: 'Pre-reserva, confirmación y pago', p: [
          'El precio mostrado en cada turno es el precio final con IVA incluido.',
          'Al enviar el formulario se hace una pre-reserva: el turno queda apartado y no se cobra nada. En menos de 24 horas confirmamos la pre-reserva por WhatsApp o email.',
          'El 18 de diciembre de 2026 enviamos a cada familia la forma de pago (Bizum, transferencia o tarjeta) con el plazo para pagar. Con el pago, la reserva queda confirmada definitivamente. Si no se paga en el plazo indicado, el turno se libera.',
        ] },
        { h: 'Cancelación y devoluciones', p: [
          'Hasta el 18 de diciembre de 2026 la familia puede anular la pre-reserva sin ningún coste, avisándonos por WhatsApp o email.',
          'Desde el 18 de diciembre de 2026, una vez confirmada y pagada, la reserva no se puede anular y no se devuelve el importe.',
          'Al tratarse de un servicio de ocio con fecha de ejecución determinada, no se aplica el derecho de desistimiento (art. 103.l del texto refundido de la Ley General para la Defensa de los Consumidores y Usuarios).',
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
          'La visita de la carta inclou salutació pel nom de pila, lectura de la carta o missatge i entrega dels regals. En la visita secreta el Pare Noel fa com si es colara a casa per a deixar els regals davall de l’arbre i els xiquets el descobrixen per sorpresa; no inclou lectura de carta, i pot saludar els xiquets o menjar-se les galletes que li deixen.',
          'Totes dues inclouen el repartiment dels regals aportats per la família i caramels (llevat que s’indique el contrari). La família entrega en mà els regals embolicats i etiquetats el mateix dia de la visita, en el punt d’entrega indicat en la reserva, uns minuts abans de l’hora reservada. No s’arrepleguen regals amb antelació.',
          'Una persona adulta ha d’estar present durant tota la visita i coordina l’accés.',
        ] },
        { h: 'Prereserva, confirmació i pagament', p: [
          'El preu que es mostra en cada torn és el preu final amb IVA inclòs.',
          'En enviar el formulari es fa una prereserva: el torn queda reservat i no es cobra res. En menys de 24 hores confirmem la prereserva per WhatsApp o correu.',
          'El 18 de desembre de 2026 enviem a cada família la forma de pagament (Bizum, transferència o targeta) amb el termini per a pagar. Amb el pagament, la reserva queda confirmada definitivament. Si no es paga en el termini indicat, el torn queda lliure.',
        ] },
        { h: 'Cancel·lació i devolucions', p: [
          'Fins al 18 de desembre de 2026 la família pot anul·lar la prereserva sense cap cost, avisant-nos per WhatsApp o correu.',
          'Des del 18 de desembre de 2026, una vegada confirmada i pagada, la reserva no es pot anul·lar i no es torna l’import.',
          'Com que és un servei d’oci amb data d’execució determinada, no s’aplica el dret de desistiment (art. 103.l del text refós de la Llei general per a la defensa dels consumidors i usuaris).',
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
