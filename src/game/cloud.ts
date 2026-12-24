/**
 * Player accounts and cloud saves on Supabase, talked to directly over HTTPS (no extra packages).
 * The project address and its public key come from .env.local at build time:
 *   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
 * The public key is meant to ship in the page; the saves table's row-level security lets each
 * player read and write only their own save.
 */

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';
const AUTH = 'sf.auth';

interface Session {
  access: string;
  refresh: string;
  expires: number;
  uid: string;
  email: string;
}

export interface CloudSave<T> {
  data: T;
  /** the row's version: its save time, exactly as the server wrote it */
  updated: string;
}

const store = {
  get(): Session | null {
    try {
      return JSON.parse(localStorage.getItem(AUTH) ?? 'null');
    } catch {
      return null;
    }
  },
  set(s: Session | null) {
    try {
      if (s) localStorage.setItem(AUTH, JSON.stringify(s));
      else localStorage.removeItem(AUTH);
    } catch {
      /* no storage: signed in for this visit only */
    }
  },
};

/** Turn Supabase's error bodies into one short sentence for the player. */
function reason(body: Record<string, unknown>, fallback: string) {
  const m = String(body.error_description ?? body.msg ?? body.message ?? body.error ?? '');
  if (/invalid login/i.test(m)) return 'That email and password do not match.';
  if (/already registered|already been registered/i.test(m)) return 'There is already an account with that email. Sign in instead.';
  if (/not confirmed/i.test(m)) return 'Confirm your email first: open the link we sent you.';
  if (/password/i.test(m) && /6|short|weak/i.test(m)) return 'Use a password of at least 6 characters.';
  if (/rate|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  return m || fallback;
}

export class Cloud {
  private s: Session | null = store.get();

  /** false when the build has no Supabase project configured: the game then plays offline only */
  get enabled() {
    // test runs (?debug) never touch a real account
    return !!(URL_ && KEY) && !location.search.includes('debug');
  }
  get email() {
    return this.s?.email ?? null;
  }
  get uid() {
    return this.s?.uid ?? null;
  }
  get signedIn() {
    return this.enabled && !!this.s;
  }

  private async auth(path: string, body: unknown) {
    const r = await fetch(`${URL_}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: r.ok, status: r.status, j };
  }

  private keep(j: Record<string, unknown>) {
    const u = j.user as { id: string; email: string };
    this.s = {
      access: String(j.access_token),
      refresh: String(j.refresh_token),
      expires: Date.now() + Number(j.expires_in ?? 3600) * 1000,
      uid: u.id,
      email: u.email,
    };
    store.set(this.s);
  }

  /** Create an account. Returns null when signed in, 'confirm' when an email link must be opened first, or an error. */
  async signUp(email: string, password: string): Promise<null | 'confirm' | string> {
    const { ok, j } = await this.auth('signup', { email, password });
    if (!ok) return reason(j, 'Could not create the account.');
    if (j.access_token) {
      this.keep(j);
      return null;
    }
    // Supabase hands back a user with no identities when the email already has an account
    const ids = (j as { identities?: unknown[] }).identities;
    if (Array.isArray(ids) && ids.length === 0) return 'There is already an account with that email. Sign in instead.';
    return 'confirm';
  }

  async signIn(email: string, password: string): Promise<null | string> {
    const { ok, j } = await this.auth('token?grant_type=password', { email, password });
    if (!ok) return reason(j, 'Could not sign in.');
    this.keep(j);
    return null;
  }

  signOut() {
    const s = this.s;
    this.s = null;
    store.set(null);
    if (s) void fetch(`${URL_}/auth/v1/logout`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${s.access}` } }).catch(() => undefined);
  }

  /** A valid access token, refreshed when close to expiry; null when signed out. */
  private async token() {
    // another open tab may have renewed the sign-in, or ended it
    this.s = store.get() ?? this.s;
    if (!this.s) return null;
    if (Date.now() < this.s.expires - 60_000) return this.s.access;
    const { ok, status, j } = await this.auth('token?grant_type=refresh_token', { refresh_token: this.s.refresh });
    // a server hiccup is not the end of the sign-in
    if (!ok && (status >= 500 || status === 429)) throw new Error(`refresh ${status}`);
    if (!ok) {
      this.s = null;
      store.set(null);
      return null;
    }
    this.keep(j);
    return this.s.access;
  }

  /** The account's saved row, or null when there is none yet. Throws when it cannot be read. */
  async load<T>(): Promise<CloudSave<T> | null> {
    const t = await this.token();
    if (!t || !this.s) return null;
    const r = await fetch(`${URL_}/rest/v1/saves?select=data,updated_at&user_id=eq.${encodeURIComponent(this.s.uid)}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${t}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`load ${r.status}`);
    const rows = (await r.json()) as { data: T; updated_at: string }[];
    return rows[0] ? { data: rows[0].data, updated: rows[0].updated_at } : null;
  }

  private request(token: string, uid: string, data: unknown, was: string | null, keepalive = false) {
    const row = { data, updated_at: new Date().toISOString() };
    const q = was === null ? '' : `&user_id=eq.${encodeURIComponent(uid)}&updated_at=eq.${encodeURIComponent(was)}`;
    return fetch(`${URL_}/rest/v1/saves?select=updated_at${q}`, {
      method: was === null ? 'POST' : 'PATCH',
      keepalive,
      signal: keepalive ? undefined : AbortSignal.timeout(8000),
      headers: { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(was === null ? { user_id: uid, ...row } : row),
    });
  }

  /**
   * Save, but only over the version we last saw (`was`; null for a first save). Returns the new
   * version, or null when another device saved in between.
   */
  async put(data: unknown, was: string | null): Promise<string | null> {
    const t = await this.token();
    if (!t || !this.s) throw new Error('signed out');
    const r = await this.request(t, this.s.uid, data, was);
    if (r.status === 409) return null;
    if (!r.ok) throw new Error(`save ${r.status}`);
    const rows = (await r.json()) as { updated_at: string }[];
    return rows[0]?.updated_at ?? null;
  }

  /** One send while the page closes; nobody is left to read the answer. */
  putLast(data: unknown, was: string) {
    if (!this.s || Date.now() > this.s.expires) return;
    void this.request(this.s.access, this.s.uid, data, was, true).catch(() => undefined);
  }
}
