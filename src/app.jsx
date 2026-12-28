import { createContext, useContext, useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { BrowserRouter, Routes, Route, Link, Navigate, useNavigate, useParams } from 'react-router-dom';

const db = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
const text = {
  ar: { brand:'لُغتي', courses:'الكورسات', login:'تسجيل الدخول', signup:'إنشاء حساب', logout:'خروج', name:'الاسم', email:'البريد الإلكتروني', pass:'كلمة المرور', enroll:'سجّل في الكورس', paid:'الدفع غير متاح حاليًا', empty:'لا يوجد محتوى بعد', loading:'جارٍ التحميل…', confirm:'راجع بريدك لتأكيد الحساب', done:'أنهيت الدرس', saved:'تم الحفظ', file:'ملف الدرس', free:'مجاني', lang:'English' },
  en: { brand:'Lughati', courses:'Courses', login:'Log in', signup:'Sign up', logout:'Log out', name:'Name', email:'Email', pass:'Password', enroll:'Enroll', paid:'Payment is not available yet', empty:'Nothing here yet', loading:'Loading…', confirm:'Check your email to confirm', done:'Mark as done', saved:'Saved', file:'Lesson file', free:'Free', lang:'العربية' }
};
const Ctx = createContext();
const useApp = () => useContext(Ctx);

function useQuery(make, deps) {
  const [s, set] = useState({ loading: true });
  const [n, setN] = useState(0);
  useEffect(() => { let on = true; set({ loading: true });
    make().then(({ data, error }) => on && set({ data, error })); return () => { on = false; }; }, [...deps, n]);
  return { ...s, reload: () => setN(n + 1) };
}
function State({ q, children }) {
  const { t } = useApp();
  if (q.loading) return <p>{t.loading}</p>;
  if (q.error) return <p className="err">{q.error.message}</p>;
  if (!q.data || q.data.length === 0) return <p>{t.empty}</p>;
  return children(q.data);
}
function Courses() {
  const { t } = useApp();
  const q = useQuery(() => db.from('courses').select('*').eq('status','approved'), []);
  return <><h1>{t.courses}</h1><State q={q}>{d => d.map(c =>
    <div className="row" key={c.id}><h3><Link to={`/courses/${c.id}`}>{c.title}</Link></h3><p>{c.subject}، {c.grade}</p></div>)}</State></>;
}
function Course() {
  const { id } = useParams(); const { t, user, profile } = useApp(); const nav = useNavigate();
  const [err, setErr] = useState('');
  const q = useQuery(() => db.from('courses').select('*, course_sections(*, lessons(id,title,position))').eq('id', id).single(), [id, user?.id]);
  const e = useQuery(() => db.from('enrollments').select('course_id').eq('course_id', id).eq('student_id', user?.id ?? '00000000-0000-0000-0000-000000000000'), [id, user?.id]);
  async function enroll() {
    if (!user) return nav('/login');
    const { error } = await db.from('enrollments').insert({ student_id: user.id, course_id: id });
    if (error) setErr(error.message); else { e.reload(); q.reload(); }
  }
  return <State q={q}>{c => <><h1>{c.title}</h1><p>{c.description}</p>
    {c.price > 0 ? <p>{c.price} EGP. {t.paid}</p> : (!user || profile?.role === 'student') && !e.data?.length && <button onClick={enroll} disabled={e.loading}>{t.enroll} ({t.free})</button>}
    <p className="err">{err}</p>
    {[...c.course_sections].sort((a,b)=>a.position-b.position).map(s => <div className="row" key={s.id}><h3>{s.title}</h3>
      {[...s.lessons].sort((a,b)=>a.position-b.position).map(l => <p key={l.id}><Link to={`/lessons/${l.id}`}>{l.title}</Link></p>)}</div>)}</>}</State>;
}
function Lesson() {
  const { id } = useParams(); const { t, user, profile } = useApp(); const [msg, setMsg] = useState('');
  const q = useQuery(() => db.from('lessons').select('*').eq('id', id).single(), [id]);
  useEffect(() => { setMsg(''); if (profile?.role === 'student')
    db.from('lesson_progress').upsert({ student_id: user.id, lesson_id: id, last_viewed: new Date().toISOString() }).then(); }, [id, profile?.role]);
  async function done() {
    const { error } = await db.from('lesson_progress').upsert({ student_id: user.id, lesson_id: id, completed: true });
    setMsg(error ? error.message : t.saved);
  }
  return <State q={q}>{l => <><h1>{l.title}</h1>
    {l.youtube_id && <iframe src={`https://www.youtube-nocookie.com/embed/${l.youtube_id}`} title={l.title} allowFullScreen />}
    {l.file_url && <p><a href={l.file_url} target="_blank" rel="noreferrer">{t.file}</a></p>}
    {profile?.role === 'student' && <button onClick={done}>{t.done}</button>} <p>{msg}</p></>}</State>;
}
function Auth({ signup }) {
  const { t, user } = useApp(); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" />;
  async function submit(ev) {
    ev.preventDefault(); setBusy(true); setMsg('');
    const { name, email, password } = Object.fromEntries(new FormData(ev.target));
    const { data, error } = signup ? await db.auth.signUp({ email, password, options: { data: { full_name: name } } })
      : await db.auth.signInWithPassword({ email, password });
    setBusy(false); if (error) setMsg(error.message); else if (!data.session) setMsg(t.confirm);
  }
  return <><h1>{signup ? t.signup : t.login}</h1><form onSubmit={submit}>
    {signup && <input name="name" placeholder={t.name} required />}
    <input name="email" type="email" placeholder={t.email} required />
    <input name="password" type="password" placeholder={t.pass} minLength={8} required />
    <button disabled={busy}>{signup ? t.signup : t.login}</button><p>{msg}</p></form></>;
}
export default function App() {
  const [lang, setLang] = useState('ar'); const [session, setSession] = useState(); const [profile, setProfile] = useState();
  const user = session?.user; const t = text[lang];
  useEffect(() => { db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = db.auth.onAuthStateChange((_, s) => setSession(s)); return () => data.subscription.unsubscribe(); }, []);
  useEffect(() => { setProfile(undefined); if (user) db.from('profiles').select('*').eq('id', user.id).single().then(r => setProfile(r.data)); }, [user?.id]);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }, [lang]);
  if (session === undefined) return <main>{t.loading}</main>;
  return <Ctx.Provider value={{ t, user, profile }}><BrowserRouter>
    <header><b>{t.brand}</b><Link to="/">{t.courses}</Link>
      {user ? <button onClick={() => db.auth.signOut()}>{t.logout}</button> : <><Link to="/login">{t.login}</Link><Link to="/signup">{t.signup}</Link></>}
      <button onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{t.lang}</button></header>
    <main><Routes><Route path="/" element={<Courses />} /><Route path="/courses/:id" element={<Course />} />
      <Route path="/lessons/:id" element={<Lesson />} /><Route path="/login" element={<Auth key="in" />} />
      <Route path="/signup" element={<Auth key="up" signup />} /><Route path="*" element={<Navigate to="/" />} /></Routes></main>
  </BrowserRouter></Ctx.Provider>;
}