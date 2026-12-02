'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

/** Barra de reserva fija en móvil. Aparece cuando el botón de la portada sale de pantalla, así el botón siempre está a la vista. */
export function StickyCta({ href, label, price }: { href: string; label: string; price: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = document.getElementById('hero-cta');
    if (!el || !('IntersectionObserver' in window)) {
      setShow(true);
      return;
    }
    // Se muestra mientras el botón de la portada no se vea entero (también si asoma cortado por abajo).
    const io = new IntersectionObserver(([e]) => setShow(e.intersectionRatio < 0.99), { threshold: [0, 0.99, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div className="sticky-cta" data-visible={show} hidden={!show}>
      <span>{price}</span>
      <Link className="btn btn-primary" href={href}>
        {label}
      </Link>
    </div>
  );
}
