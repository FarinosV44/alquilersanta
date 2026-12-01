import { loginAction } from '../actions';

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="admin-main" style={{ maxWidth: 420 }}>
      <h1>Acceso del equipo</h1>
      {sp.error && <p className="flash flash-error" role="alert">Email o contraseña incorrectos, o acceso revocado.</p>}
      <form action={loginAction} className="card">
        <input type="hidden" name="next" value={sp.next || '/admin'} />
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="username" required /></div>
        <div className="field"><label htmlFor="password">Contraseña</label><input id="password" name="password" type="password" autoComplete="current-password" required style={{ font: 'inherit', padding: '.7rem', border: '2px solid #cfc3b9', borderRadius: 8, minHeight: 48 }} /></div>
        <button className="btn btn-red" type="submit">Entrar</button>
      </form>
    </main>
  );
}
