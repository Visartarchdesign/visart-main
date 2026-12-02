// Cloudflare Pages Function — /api/guruh-boshqaruv
// Visart Moliya ilovasi (prorab) uchun Telegram guruhlarini boshqarish:
//   holat  — obyektning mijoz/usta guruhi ulanganmi
//   kod    — guruhni ulash kodi (guruhda `/ulash <kod>` yoziladi)
//   uz     — guruhni obyektdan uzish (guruhga hech qanday xabar yuborilmaydi)
// Auth: Authorization: Bearer <Supabase foydalanuvchi JWT'i>. Faqat prorab, faqat o'z kompaniyasining obyekti.
// Mijoz guruhlariga bu endpoint HECH QACHON xabar yubormaydi.
import { kodYarat } from '../_lib/guruhKod.js';
import { xatoYoz } from '../_lib/xato.js';

const ORIGINS = ['https://app.visartdesign.uz', 'https://visartdesign.uz'];
function cors(request) {
  const o = request.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}
const json = (request, data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(request) } });

async function sb(env, path, init = {}) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json', Prefer: init.prefer || 'return=representation' },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Supabase ${path} -> ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function guruhNomi(env, chatId) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.MIJOZ_BOT_TOKEN}/getChat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId }), signal: AbortSignal.timeout(4000) });
    const d = await r.json();
    return (d.result && d.result.title) || null;
  } catch (e) { return null; }
}

const JADVAL = { m: 'visart_loyiha_guruhlar', u: 'usta_guruhlar' };

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
  if (request.method !== 'POST') return json(request, { ok: false, error: 'method_not_allowed' }, 405);
  try {
    const jwt = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jwt) return json(request, { ok: false, error: 'unauthorized' }, 401);
    const u = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(8000) });
    if (!u.ok) return json(request, { ok: false, error: 'unauthorized' }, 401);
    const user = await u.json();
    const pr = await sb(env, `prorablar?user_id=eq.${encodeURIComponent(user.id)}&select=login,kompaniya_id&limit=1`);
    if (!pr || !pr[0]) return json(request, { ok: false, error: 'forbidden' }, 403);

    const body = await request.json().catch(() => ({}));
    const obyektId = String(body.obyekt_id || '');
    if (!obyektId) return json(request, { ok: false, error: 'obyekt_id_kerak' }, 400);
    const ob = await sb(env, `obyektlar?id=eq.${encodeURIComponent(obyektId)}&select=id,kompaniya_id&limit=1`);
    if (!ob || !ob[0] || String(ob[0].kompaniya_id) !== String(pr[0].kompaniya_id)) return json(request, { ok: false, error: 'forbidden' }, 403);

    const amal = body.amal;
    if (amal === 'holat') {
      const [m, us] = await Promise.all([
        sb(env, `visart_loyiha_guruhlar?obyekt_id=eq.${encodeURIComponent(obyektId)}&select=telegram_chat_id`),
        sb(env, `usta_guruhlar?obyekt_id=eq.${encodeURIComponent(obyektId)}&select=telegram_chat_id`),
      ]);
      const [mn, un] = await Promise.all([m[0] ? guruhNomi(env, m[0].telegram_chat_id) : null, us[0] ? guruhNomi(env, us[0].telegram_chat_id) : null]);
      return json(request, { ok: true, mijoz: m[0] ? { nom: mn || 'Telegram guruh' } : null, usta: us[0] ? { nom: un || 'Telegram guruh' } : null });
    }
    const rol = body.rol === 'u' ? 'u' : 'm';
    if (amal === 'kod') {
      const kod = await kodYarat(env, rol, obyektId, 20);
      return json(request, { ok: true, kod, buyruq: `/ulash ${kod}`, amal_qilish_daqiqa: 20 });
    }
    if (amal === 'uz') {
      await sb(env, `${JADVAL[rol]}?obyekt_id=eq.${encodeURIComponent(obyektId)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return json(request, { ok: true });
    }
    return json(request, { ok: false, error: 'amal_notogri' }, 400);
  } catch (e) {
    await xatoYoz(env, 'guruh-boshqaruv', e);
    return json(request, { ok: false, error: 'server_error' }, 500);
  }
}
