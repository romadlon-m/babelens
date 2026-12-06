const SUPABASE_URL = 'https://cyqqohycenkoludiefgq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_cuOUAfPmSs0ooVWrvbcISQ_VF5eOStv';

window.db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

async function requireAuth() {
  const { data: { session } } = await window.db.auth.getSession();
  if (!session) {
    const returnTo = window.location.pathname.split('/').pop() + window.location.search;
    window.location.replace('login.html?return=' + encodeURIComponent(returnTo));
    return null;
  }
  const { data: profile } = await window.db
    .from('profiles')
    .select('must_change_password, nip_lama, nama, is_admin, is_labeler')
    .eq('id', session.user.id)
    .single();

  if (profile?.must_change_password) {
    window.location.replace('change-password.html');
    return null;
  }

  if (!sessionStorage.getItem('session_logged')) {
    sessionStorage.setItem('session_logged', '1');
    window.db.from('user_events').insert({
      user_id: session.user.id,
      event_type: 'session_resume',
      payload: {}
    }).then(({ error }) => { if (error) console.error(error); });
  }

  return { session, profile };
}

async function signIn(nipLama, password) {
  const email = `${nipLama}@babelens.internal`;
  const result = await window.db.auth.signInWithPassword({ email, password });
  if (!result.error && result.data.session) {
    // Awaited on purpose (found + fixed 2026-09-30 via live testing): the
    // caller (login.js's handleLogin()) redirects immediately after signIn()
    // resolves, and a fire-and-forget insert here was still in flight when
    // that navigation fired, so the browser aborted the request
    // (net::ERR_ABORTED) before it reached Supabase — every login silently
    // failed to log its 'login' user_events row, breaking notify_login's
    // Discord ping and starving admin-users.js's "Aktivitas Terakhir" column
    // of its primary signal (it fell back to session_resume only). The
    // error is still just logged, not surfaced to the user or allowed to
    // block login — this only guarantees the request is sent before the
    // caller can navigate away.
    const { error } = await window.db.from('user_events').insert({
      user_id: result.data.session.user.id,
      event_type: 'login',
      payload: { method: 'password' }
    });
    if (error) console.error(error);
  }
  return result;
}

async function signOut() {
  _profileMemo = null;
  await window.db.auth.signOut();
  window.location.replace('index.html');
}

// Memoized per page load, keyed by user id (2026-12-07): the header widget
// (sidebar.js) and the onboarding check (onboarding-tour.js) both call this on
// the same page, which used to issue the same `profiles` query twice. Cleared on
// failure (so a retry can succeed), on logout, and after markOnboardingSeen().
let _profileMemo = null;

async function getCurrentProfile() {
  const { data: { session } } = await window.db.auth.getSession();
  if (!session) { _profileMemo = null; return null; }
  if (_profileMemo && _profileMemo.id === session.user.id) return _profileMemo.promise;

  const promise = (async () => {
    const { data, error } = await window.db
      .from('profiles')
      .select('id, nip_lama, nama, must_change_password, is_admin, is_labeler, has_seen_onboarding')
      .eq('id', session.user.id)
      .single();
    console.log('[getCurrentProfile]', { data, error });
    if (error || !data) _profileMemo = null;
    return data;
  })();
  _profileMemo = { id: session.user.id, promise };
  return promise;
}

async function markOnboardingSeen(userId) {
  _profileMemo = null;
  const { error } = await window.db
    .from('profiles')
    .update({ has_seen_onboarding: true })
    .eq('id', userId);
  if (error) console.error('[markOnboardingSeen]', error);
}

window.db.auth.onAuthStateChange((event, session) => {
  console.log('AUTH EVENT:', event);
});