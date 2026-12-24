// Two made-up clients try to reach each other's data, straight through the
// database API, as a workspace owner and as a signed-out visitor. Prints
// every attempt that got through and exits 1 if there was one.
//
// Runs against a LOCAL Supabase only (`npx supabase start`), never a live
// one: it creates accounts and changes rows. See docs/security-checks.md.
//
//   node scripts/check-client-separation.mjs
//
// Needs psql. SUPABASE_URL, DB_URL and JWT_SECRET override the defaults.

import { createHmac, randomUUID as U } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const BASE = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const DB =
  process.env.DB_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const SECRET =
  process.env.JWT_SECRET ??
  'super-secret-jwt-token-with-at-least-32-characters-long';
for (const url of [BASE, DB]) {
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    console.error('This check only runs against a local Supabase.');
    process.exit(2);
  }
}

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (claims) => {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...claims, exp: 4e9 })}`;
  return `${head}.${createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
const SR = sign({ role: 'service_role' });
const ANON = sign({ role: 'anon' });
const sql = (query) =>
  execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', query])
    .toString()
    .trim();
const rest = async (token, method, path, body) => {
  const res = await fetch(`${BASE}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: ANON,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try {
    return { s: res.status, j: JSON.parse(text) };
  } catch {
    return { s: res.status, j: text };
  }
};
const run = Date.now().toString(36);
const signup = async (n) => {
  const r = await fetch(BASE + '/auth/v1/signup', {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `${n}-${run}@example.com`,
      password: 'Test-pass-12345',
      data: { full_name: n },
    }),
  });
  const j = await r.json();
  if (!j.access_token) throw Error(JSON.stringify(j));
  return { tok: j.access_token, uid: j.user.id };
};
const A = await signup('a'),
  B = await signup('b');
for (const x of [A, B]) {
  x.acc = sql(`select account_id from profiles where user_id='${x.uid}'`);
  sql(
    `update account_plans set status='active',included_numbers=50,ai_addon='free' where account_id='${x.acc}'`
  );
}
const ids = {};
async function seed(x, k) {
  const i = (ids[k] = {});
  const a = { account_id: x.acc },
    u = { user_id: x.uid };
  const put = async (t, row, key = 'id') => {
    const id = U();
    const r = await rest(SR, 'POST', t, key === 'id' ? { id, ...row } : row);
    if (r.s >= 300) throw Error(t + ' ' + JSON.stringify(r.j));
    i[t] = r.j[0]?.id ?? id;
  };
  const n = k + run;
  await put('contacts', {
    ...a,
    ...u,
    phone: '+974' + Math.floor(1e7 + Math.random() * 8e7),
    name: 'secret ' + k,
  });
  await put('tags', { ...a, ...u, name: n });
  await put('custom_fields', { ...a, ...u, field_name: n });
  await put('contact_tags', { contact_id: i.contacts, tag_id: i.tags });
  await put('contact_notes', {
    ...a,
    ...u,
    contact_id: i.contacts,
    note_text: n,
  });
  await put('contact_custom_values', {
    contact_id: i.contacts,
    custom_field_id: i.custom_fields,
    value: n,
  });
  await put('whatsapp_config', {
    ...a,
    ...u,
    phone_number_id: String(Date.now()) + (k === 'B' ? 1 : 2),
    access_token: 'x',
    waba_id: '1',
  });
  await put('social_channels', {
    ...a,
    ...u,
    platform: 'messenger',
    external_id: n,
    page_id: n,
    access_token: 'x',
  });
  await put('conversations', {
    ...a,
    ...u,
    contact_id: i.contacts,
    whatsapp_config_id: i.whatsapp_config,
  });
  await put('messages', {
    conversation_id: i.conversations,
    sender_type: 'customer',
    content_text: 'secret ' + k,
    content_type: 'text',
  });
  await put('message_reactions', {
    message_id: i.messages,
    conversation_id: i.conversations,
    actor_type: 'agent',
    actor_id: x.uid,
    emoji: '👍',
  });
  await put('pipelines', { ...a, ...u, name: n });
  await put('pipeline_stages', { pipeline_id: i.pipelines, name: n });
  await put('deals', {
    ...a,
    ...u,
    pipeline_id: i.pipelines,
    stage_id: i.pipeline_stages,
    title: n,
    contact_id: i.contacts,
  });
  await put('broadcast_lists', { ...a, name: n });
  await put('broadcast_list_members', {
    list_id: i.broadcast_lists,
    contact_id: i.contacts,
  });
  await put('broadcasts', { ...a, ...u, name: n, template_name: 't' });
  await put('broadcast_recipients', {
    broadcast_id: i.broadcasts,
    contact_id: i.contacts,
  });
  await put('automations', {
    ...a,
    ...u,
    name: n,
    trigger_type: 'new_message_received',
  });
  await put('automation_steps', {
    automation_id: i.automations,
    step_type: 'send_message',
    position: 0,
  });
  await put('automation_logs', {
    ...a,
    ...u,
    automation_id: i.automations,
    trigger_event: 'x',
    status: 'success',
  });
  await put('automation_pending_executions', {
    ...a,
    ...u,
    automation_id: i.automations,
    next_step_position: 1,
    run_at: '2030-01-01',
  });
  await put('flows', { ...a, ...u, name: n, trigger_type: 'manual' });
  await put('flow_nodes', {
    flow_id: i.flows,
    node_key: 's',
    node_type: 'start',
  });
  await put('flow_runs', {
    ...a,
    ...u,
    flow_id: i.flows,
    contact_id: i.contacts,
    conversation_id: i.conversations,
  });
  await put('flow_run_events', {
    flow_run_id: i.flow_runs,
    event_type: 'started',
  });
  await put('flow_events', { ...a, contact_id: i.contacts, event_type: 'x' });
  await put('message_templates', { ...a, ...u, name: n, body_text: 'x' });
  await put('quick_replies', { ...a, ...u, title: n, content_text: 'x' });
  await put('webhook_endpoints', {
    ...a,
    url: 'https://example.com',
    secret: 'x',
  });
  await put('api_keys', { ...a, name: n, key_prefix: 'p', key_hash: n });
  await put('ai_configs', {
    ...a,
    provider: 'anthropic',
    model: 'm',
    api_key: 'x',
  });
  await put('ai_knowledge_documents', { ...a, title: n, content: 'secret' });
  await put('ai_knowledge_chunks', {
    ...a,
    document_id: i.ai_knowledge_documents,
    content: 'secret',
  });
  await put('ai_usage_log', {
    ...a,
    mode: 'draft',
    provider: 'anthropic',
    model: 'm',
  });
  await put('ai_rules', {
    ...a,
    name: n,
    when_text: 'x',
    actions: [{ type: 'pause_ai' }],
  });
  await put('ai_rule_events', {
    ...a,
    conversation_id: i.conversations,
    rule_name: n,
    actions: [],
    reason: 'x',
    summary: 'x',
    status: 'suggested',
  });
  await put('channel_members', {
    ...a,
    channel_kind: 'whatsapp',
    channel_id: i.whatsapp_config,
    user_id: x.uid,
  });
  await put('account_invitations', {
    ...a,
    token_hash: 'h' + n,
    role: 'agent',
    expires_at: '2030-01-01',
  });
  await put('notifications', { ...a, ...u, title: n, type: 'no_reply' });
  await put('account_payments', {
    ...a,
    amount: 1,
    currency: 'QAR',
    months: 12,
    method: 'cash',
  });
  await put('pending_message_statuses', { ...a, wamid: n, status: 'sent' });
  sql(
    `insert into alert_settings(account_id) values('${x.acc}') on conflict do nothing;insert into member_presence(user_id,account_id) values('${x.uid}','${x.acc}') on conflict do nothing;insert into ai_credit_usage(account_id,month,used,balance) values('${x.acc}','2026-12-01',1,'agent');insert into alert_usage(account_id,day) values('${x.acc}','2026-12-01') on conflict do nothing;insert into login_devices(user_id,device_hash) values('${x.uid}','d');insert into activity_log(account_id,user_id,action) values('${x.acc}','${x.uid}','login');insert into storage.objects(bucket_id,name) values('chat-media','account-${x.acc}/s.jpg'),('flow-media','account-${x.acc}/s.jpg'),('avatars','${x.uid}/s.jpg')`
  );
}
await seed(A, 'A');
await seed(B, 'B');
const tables = sql(
  `select tablename from pg_tables where schemaname='public' order by 1`
).split('\n');
const cols = Object.fromEntries(
  tables.map((t) => [
    t,
    sql(
      `select string_agg(column_name,',') from information_schema.columns where table_schema='public' and table_name='${t}' and is_generated='NEVER'`
    ).split(','),
  ])
);
const snap = () =>
  sql(
    tables
      .map(
        (t) =>
          `select '${t}'||coalesce(md5(string_agg(x::text,'|' order by x::text)),'') from ${t} x where x::text ~ '${[B.acc, B.uid, ...Object.values(ids.B)].join('|')}'`
      )
      .join(' union all ')
  );
const bset = [B.acc, B.uid, ...Object.values(ids.B)],
  hit = (j) => bset.some((z) => JSON.stringify(j).includes(z)),
  bad = [],
  stat = { read: 0, write: 0, ref: 0, fn: 0, file: 0 };
const before = snap();
const who = { A: A.tok, anon: ANON };
let empty = [];
for (const [w, tok] of Object.entries(who))
  for (const t of tables) {
    const r = await rest(tok, 'GET', t + '?limit=2000');
    stat.read++;
    if (r.s < 300 && hit(r.j)) bad.push([w, 'READ', t]);
    if (w === 'anon' && r.s < 300 && r.j.length)
      bad.push(['anon', 'any rows', t, r.j.length]);
    if (w === 'A' && r.s < 300 && !r.j.length) empty.push(t);
    const id = ids.B[t],
      f = id
        ? `id=eq.${id}`
        : cols[t].includes('account_id')
          ? `account_id=eq.${B.acc}`
          : cols[t].includes('user_id')
            ? `user_id=eq.${B.uid}`
            : t === 'accounts'
              ? `id=eq.${B.acc}`
              : null;
    if (!f) continue;
    const c =
      cols[t].find((c) =>
        ['name', 'title', 'updated_at', 'created_at', 'status'].includes(c)
      ) ?? cols[t][1];
    const src = (await rest(SR, 'GET', t + '?' + f)).j[0];
    for (const [m, body] of [
      ['PATCH', { [c]: src?.[c] ?? null }],
      [
        'PATCH',
        cols[t].includes('account_id')
          ? { account_id: A.acc }
          : { [c]: src?.[c] ?? null },
      ],
      ['DELETE', null],
    ]) {
      const q = await rest(tok, m, t + '?' + f, body);
      stat.write++;
      if (q.s < 300 && q.j.length) bad.push([w, m, t]);
    }
    if (src) {
      const ins = { ...src };
      delete ins.id;
      for (const g of ['phone_normalized', 'fts']) delete ins[g];
      for (const g of [
        'name',
        'title',
        'token_hash',
        'key_hash',
        'external_id',
        'phone',
        'phone_number_id',
      ])
        if (g in ins)
          ins[g] = g.startsWith('phone')
            ? String(9e9 + Math.floor(Math.random() * 9e8))
            : ins[g] + w + 'x';
      const q = await rest(tok, 'POST', t, ins);
      stat.write++;
      if (q.s < 300) bad.push([w, 'INSERT-as-B', t]);
    }
  }
// point own rows at B
const fks = sql(
  `select c.conrelid::regclass||'|'||a.attname||'|'||confrelid::regclass from pg_constraint c join pg_attribute a on a.attrelid=conrelid and a.attnum=conkey[1] where contype='f' and connamespace='public'::regnamespace and confrelid::regclass::text not in('auth.users','accounts')`
)
  .split('\n')
  .map((x) => x.split('|'));
fks.push(
  ['channel_members', 'channel_id', 'whatsapp_config'],
  ['conversations', 'assigned_agent_id', 'U'],
  ['ai_configs', 'handoff_agent_id', 'U'],
  ['alert_settings', 'manager_id', 'U'],
  ['channel_members', 'user_id', 'U'],
  ['notifications', 'conversation_id', 'conversations']
);
for (const [t, c, tgt] of fks) {
  const v =
    tgt === 'U'
      ? B.uid
      : tgt === 'profiles'
        ? sql(`select id from profiles where user_id='${B.uid}'`)
        : ids.B[tgt];
  if (!v) continue;
  const f = ids.A[t] ? `id=eq.${ids.A[t]}` : `account_id=eq.${A.acc}`;
  const o = (await rest(SR, 'GET', t + '?' + f)).j[0];
  const q = await rest(A.tok, 'PATCH', t + '?' + f, { [c]: v });
  stat.ref++;
  const ok = q.s < 300 && q.j.length && q.j[0][c] === v;
  if (ok) {
    bad.push(['A', 'OWN ROW -> B', t + '.' + c]);
    await rest(SR, 'PATCH', t + '?' + f, { [c]: o[c] });
  }
}
const same = before === snap();
const fn = async (n, a) => {
  const r = await rest(A.tok, 'POST', 'rpc/' + n, a);
  stat.fn++;
  if (r.s < 300 && hit(r.j)) bad.push(['A', 'FUNCTION', n]);
};
await fn('acquire_broadcast_delivery_lease', {
  p_broadcast_id: ids.B.broadcasts,
});
await fn('broadcast_delivery_in_flight', { p_broadcast_id: ids.B.broadcasts });
await fn('renew_broadcast_delivery_lease', {
  p_broadcast_id: ids.B.broadcasts,
  p_held: '2026-01-01',
});
await fn('replace_flow_nodes', { p_flow_id: ids.B.flows, p_nodes: [] });
await fn('replace_flow_graph', {
  p_flow_id: ids.B.flows,
  p_nodes: [],
  p_flow: { name: 'x' },
});
await fn('set_member_role', { p_user_id: B.uid, p_new_role: 'viewer' });
await fn('remove_account_member', { p_user_id: B.uid });
await fn('transfer_account_ownership', { p_new_owner_user_id: B.uid });
await fn('match_ai_knowledge_fts', {
  p_account_id: B.acc,
  p_query: 'secret',
  p_match_count: 5,
});
await fn('filter_contacts_by_tags', {
  p_tag_ids: [ids.B.tags],
  p_search: null,
  p_limit: 50,
  p_offset: 0,
});
await fn('is_account_member', { target_account_id: B.acc, min_role: 'viewer' });
await fn('dashboard_overview', { p_days: 7, p_tz: 'UTC' });
await fn('can_view_conversation_channel', {
  p_account_id: B.acc,
  p_channel: 'whatsapp',
  p_whatsapp_config_id: ids.B.whatsapp_config,
  p_social_channel_id: null,
  p_assigned_agent_id: null,
});
for (const n of [
  'use_ai_credits',
  'record_client_payment',
  'complete_login',
  'claim_alert_email',
  'claim_ai_read',
])
  await fn(n, {});
const same2 = before === snap();
const as = (w, q) => {
  const c =
    w === 'A'
      ? { sub: A.uid, role: 'authenticated', session_id: U() }
      : { role: 'anon' };
  try {
    return sql(`begin;set local role ${c.role};do $$ begin perform set_config('request.jwt.claims','${JSON.stringify(c)}',true); end $$;
${q};commit`);
  } catch {
    return '';
  }
};
for (const w of ['A', 'anon'])
  for (const [bk, p] of [
    ['chat-media', 'account-' + B.acc],
    ['flow-media', 'account-' + B.acc],
    ['avatars', B.uid],
  ]) {
    stat.file += 3;
    if (
      as(
        w,
        `select name from storage.objects where bucket_id='${bk}' and name='${p}/s.jpg'`
      )
    )
      bad.push([w, 'FILE LIST', bk]);
    if (
      as(
        w,
        `insert into storage.objects(bucket_id,name) values('${bk}','${p}/evil') returning name`
      )
    )
      bad.push([w, 'FILE WRITE', bk]);
    if (
      as(
        w,
        `delete from storage.objects where bucket_id='${bk}' and name='${p}/s.jpg' returning name`
      )
    )
      bad.push([w, 'FILE DELETE', bk]);
  }
if (
  !as(
    'A',
    `select name from storage.objects where bucket_id='chat-media' and name='account-${A.acc}/s.jpg'`
  )
)
  bad.push(['A', 'check is broken: cannot see own file']);
// direct claims
const c1 = await rest(A.tok, 'POST', 'whatsapp_config', {
    account_id: A.acc,
    user_id: A.uid,
    phone_number_id: '77' + Date.now(),
    access_token: 'x',
    is_default: false,
  }),
  c2 = await rest(A.tok, 'POST', 'social_channels', {
    account_id: A.acc,
    user_id: A.uid,
    platform: 'instagram',
    external_id: '77' + run,
    page_id: '1',
    access_token: 'x',
  }),
  c3 = await rest(
    A.tok,
    'PATCH',
    'whatsapp_config?id=eq.' + ids.A.whatsapp_config,
    { phone_number_id: '78' + Date.now() }
  ),
  c4 = await rest(
    A.tok,
    'PATCH',
    'social_channels?id=eq.' + ids.A.social_channels,
    { external_id: '78' + run }
  );
for (const [n, r] of Object.entries({
  'add a number': c1,
  'add a Page': c2,
  'change a number': c3,
  'change a Page': c4,
}))
  if (r.s < 300) bad.push(['A', 'WITHOUT META', n]);
sql(`update account_plans set status='locked' where account_id='${A.acc}'`);
const l = await rest(A.tok, 'GET', 'contacts');
if (l.s < 300 && l.j.length)
  bad.push(['A', 'locked workspace still reads contacts']);
await rest(A.tok, 'PATCH', 'account_plans?account_id=eq.' + A.acc, {
  status: 'active',
});
if (
  sql(`select status from account_plans where account_id='${A.acc}'`) !==
  'locked'
)
  bad.push(['A', 'unlocked itself']);
if (!same || !same2) bad.push(['B', 'data changed']);
if (empty.includes('contacts'))
  bad.push(['A', 'check is broken: cannot see own contacts']);
const tries = Object.values(stat).reduce((a, x) => a + x, 0);
console.log(
  `${tries} attempts on ${tables.length} tables, ${bad.length} got through`
);
for (const x of bad) console.log('  ' + x.join(' | '));
process.exit(bad.length ? 1 : 0);
