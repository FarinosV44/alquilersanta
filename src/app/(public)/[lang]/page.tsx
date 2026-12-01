import Image from 'next/image';
import Link from 'next/link';
import { getDict, fmt, localityName, isLang, type Lang } from '@/lib/i18n';
import { formatEur } from '@/lib/money';
import { publicLocalities, activeCampaignTiers } from '@/lib/public-data';
import { getIssuer } from '@/lib/settings';
import { StickyCta } from '@/components/StickyCta';
import { Snow, TreeLine, Baubles } from '@/components/Christmas';

export const dynamic = 'force-dynamic';

export default async function Landing({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: l } = await params;
  const lang = (isLang(l) ? l : 'es') as Lang;
  const t = getDict(lang);
  const [locs, tiers, issuer] = await Promise.all([publicLocalities(), activeCampaignTiers(), getIssuer()]);
  const minPrice = tiers.length ? Math.min(...tiers.map((x) => x.price_cents)) : 5995;
  const book = `/${lang}/reservar`;

  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <Snow />
        <div className="hero-photo">
          <Image
            src="/images/hero-papa-noel-monasterio.jpg"
            alt={t.meta.ogAlt}
            fill
            priority
            sizes="(min-width: 960px) 46vw, 100vw"
            style={{ objectFit: 'cover', objectPosition: '50% 30%' }}
          />
          <span className="photo-note">{t.hero.photoNote}</span>
        </div>
        <div className="hero-copy">
          <h1 id="hero-title">{t.hero.title}</h1>
          <p className="hero-text">{t.hero.text}</p>
          <div className="hero-actions">
            <Link className="btn btn-primary btn-lg" href={book} id="hero-cta">
              {t.hero.cta}
            </Link>
            <p className="hero-meta">
              {fmt(t.hero.priceFrom, { price: formatEur(minPrice, lang) })}
              <br />
              {t.hero.where}
            </p>
          </div>
        </div>
      </section>

      <TreeLine fill="#ffffff" />

      <StickyCta href={book} label={t.hero.cta} price={fmt(t.hero.priceFrom, { price: formatEur(minPrice, lang) })} />

      <section className="section steps" aria-labelledby="steps-title">
        <div className="wrap">
          <h2 id="steps-title">{t.steps.title}</h2>
          <ol className="step-list">
            {t.steps.items.map((s, i) => (
              <li key={i}>
                <span className="step-n" aria-hidden="true">{i + 1}</span>
                <div>
                  <h3>{s.t}</h3>
                  <p>{s.d}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section modes" id="visitas" aria-labelledby="modes-title">
        <Baubles className="right" />
        <div className="wrap">
          <h2 id="modes-title">{t.modes.title}</h2>
          <p className="lede">{t.modes.subtitle}</p>
          <div className="mode-grid">
            {(['carta', 'secreta'] as const).map((m) => {
              const md = t.modes[m];
              return (
                <article className={`mode mode-${m}`} key={m} aria-labelledby={`mode-${m}`}>
                  <div className="mode-photo">
                    <Image src={`/images/visita-${m}.jpg`} alt={md.alt} fill sizes="(min-width: 960px) 44vw, 100vw" style={{ objectFit: 'cover', objectPosition: m === 'carta' ? '30% 40%' : '55% 50%' }} />
                    <span className="photo-note">{t.hero.photoNote}</span>
                  </div>
                  <div className="mode-body">
                    <h3 id={`mode-${m}`}>{md.name}</h3>
                    <p className="mode-scene">{md.scene}</p>
                    <ul>
                      {md.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                    <Link className="btn btn-ghost" href={`${book}?m=${m}`}>
                      {t.modes.choose}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="section gifts" id="regalos" aria-labelledby="gifts-title">
        <Baubles className="left" />
        <Baubles className="right" />
        <div className="wrap narrow">
          <h2 id="gifts-title">{t.gifts.title}</h2>
          <p className="lede">{t.gifts.p1}</p>
          <ul className="gift-list">
            {t.gifts.items.map((g, i) => (
              <li key={i}>{g}</li>
            ))}
          </ul>
          <p>{t.gifts.candies}</p>
        </div>
      </section>

      <section className="section horarios" id="horarios" aria-labelledby="horarios-title">
        <div className="wrap">
          <h2 id="horarios-title">{t.calendar.chooseLocality}</h2>
          <ul className="locality-picks">
            {locs.map((loc) => (
              <li key={loc.slug}>
                <Link href={`${book}?l=${loc.slug}`} className="locality-pick">
                  {localityName(loc, lang)}
                </Link>
              </li>
            ))}
          </ul>
          <div className="price-card" aria-labelledby="price-title">
            <h3 id="price-title">{t.price.title}</h3>
            <table className="price-table">
              <tbody>
                {tiers.map((x, i) => (
                  <tr key={i}>
                    <th scope="row">
                      {x.from} – {x.to}
                      {i === tiers.length - 1 && x.from < '12:00' ? (lang === 'ca' ? ' (ja del 25)' : ' (ya del 25)') : ''}
                    </th>
                    <td>{formatEur(x.price_cents, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="fine">{t.price.note}</p>
          </div>
        </div>
      </section>

      <section className="section faq" id="preguntas" aria-labelledby="faq-title">
        <Baubles className="right" />
        <div className="wrap narrow">
          <h2 id="faq-title">{t.faq.title}</h2>
          {t.faq.items.map((f, i) => (
            <details key={i}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="section provider" aria-labelledby="provider-title">
        <div className="wrap narrow">
          <h2 id="provider-title">{t.provider.title}</h2>
          <p>{fmt(t.provider.text, { legal: issuer.legal_name, registry: issuer.registry })}</p>
          <Link className="btn btn-primary" href={book}>
            {t.hero.cta}
          </Link>
        </div>
      </section>
    </>
  );
}
