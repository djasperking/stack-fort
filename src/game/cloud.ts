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

export interface CloudSave {
  /** the game's own save object, as stored in localStorage */
  data: Record<string, unknown>;
  updated: number;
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
  private pending: Record<string, unknown> | null = null;
  private timer = 0;

  /** false when the build has no Supabase project configured: the game then plays offline only */
  get enabled() {
    return !!(URL_ && KEY);
  }
  get email() {
    return this.s?.email ?? null;
  }
  get signedIn() {
    return !!this.s;
  }

  private async auth(path: string, body: unknown) {
    const r = await fetch(`${URL_}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: r.ok, j };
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
    if (!this.s) return null;
    if (Date.now() < this.s.expires - 60_000) return this.s.access;
    const { ok, j } = await this.auth('token?grant_type=refresh_token', { refresh_token: this.s.refresh });
    if (!ok) {
      this.s = null;
      store.set(null);
      return null;
    }
    this.keep(j);
    return this.s.access;
  }

  async load(): Promise<CloudSave | null> {
    const t = await this.token();
    if (!t || !this.s) return null;
    const r = await fetch(`${URL_}/rest/v1/saves?select=data,updated_at&user_id=eq.${encodeURIComponent(this.s.uid)}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${t}` },
    });
    if (!r.ok) return null;
    const rows = (await r.json()) as { data: Record<string, unknown>; updated_at: string }[];
    return rows[0] ? { data: rows[0].data, updated: Date.parse(rows[0].updated_at) } : null;
  }

  private async put(data: Record<string, unknown>) {
    const t = await this.token();
    if (!t || !this.s) return false;
    const r = await fetch(`${URL_}/rest/v1/saves?on_conflict=user_id`, {
      method: 'POST',
      headers: {
        apikey: KEY,
        Authorization: `Bearer ${t}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({ user_id: this.s.uid, data, updated_at: new Date().toISOString() }),
    });
    return r.ok;
  }

  /** Save soon: at most every 15 seconds, so frequent game saves do not flood the server. */
  queue(data: Record<string, unknown>) {
    if (!this.enabled || !this.s) return;
    this.pending = data;
    if (this.timer) return;
    this.timer = window.setTimeout(() => this.flush(), 15_000);
  }

  /** Send any waiting save now (also when the page is hidden or closed). */
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = 0;
    const d = this.pending;
    this.pending = null;
    if (d) void this.put(d).catch(() => (this.pending ??= d));
  }

  /** Upload right away (used after signing in, to keep a fort made before the account). */
  async uploadNow(data: Record<string, unknown>) {
    return this.put(data).catch(() => false);
  }
}
