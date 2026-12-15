// Legt fuer die Vorschau (NUR lokale DB) den Haushalt "WG Sonnenweg" von Eric mit Anna und Ben neu an: ein paar Aufgaben,
// Spuel- und Waschmaschine, Essen heute/morgen, die Rotations-Testaufgabe (Punkt 7) und "Katzenklo" dauernd (Punkt C).
// Ein vorhandener Haushalt gleichen Namens von Eric wird vorher entfernt.
import { execFileSync } from 'node:child_process';
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim().split('\n').pop();
const als = n => `select set_config('request.jwt.claims', json_build_object('sub', (select id from public.wl_profiles where name = '${n}' limit 1), 'role', 'authenticated')::text, false);\n`;
const id = n => `(select id from public.wl_profiles where name = '${n}' limit 1)`;
sql(`delete from public.hh_households where name = 'WG Sonnenweg' and id in (select household_id from public.hh_members m join public.wl_profiles p on p.id = m.user_id where p.name = 'Eric');`);
const hid = sql(als('Eric') + `select public.hh_household_save(null, 'WG Sonnenweg', '🏡');`);
const code = sql(als('Eric') + `select public.hh_invite('${hid}');`);
for (const n of ['Anna', 'Ben']) sql(als(n) + `select public.hh_join('${code}');`);
sql(`insert into public.hh_settings (user_id, fav_household) select id, '${hid}' from public.wl_profiles where name in ('Eric', 'Anna', 'Ben') on conflict (user_id) do update set fav_household = excluded.fav_household;`);
const task = p => sql(als('Eric') + `select public.hh_task_save('${hid}', '${JSON.stringify(p).replace(/'/g, "''")}'::jsonb);`);
task({ title: 'Müll rausbringen', emoji: '🗑️', area: 'Küche', freq_unit: 'tag', freq_n: 2, effort: 1, mode: 'frei' });
task({ title: 'Staubsaugen', emoji: '🧹', area: 'Wohnung', freq_unit: 'woche', freq_n: 1, effort: 2, mode: 'fest', assignee: null });
sql(als('Eric') + `select public.hh_task_save('${hid}', jsonb_build_object('title', 'Staubsaugen', 'emoji', '🧹', 'area', 'Wohnung', 'freq_unit', 'woche', 'freq_n', 1, 'effort', 2, 'mode', 'fest', 'assignee', ${id('Eric')}));`);
sql(als('Eric') + `select public.hh_task_save('${hid}', jsonb_build_object('title', 'Bad putzen (Test Rotation)', 'emoji', '🛁', 'area', 'Bad', 'freq_unit', 'woche', 'freq_n', 1, 'effort', 3, 'mode', 'rotation',
  'assignee', ${id('Eric')}, 'rot_order', jsonb_build_array(${id('Eric')}, ${id('Anna')}, ${id('Ben')})));`);
const rot = sql(`select id from public.hh_tasks where household_id = '${hid}' and title = 'Bad putzen (Test Rotation)'`);
sql(als('Eric') + `select public.hh_task_rot_skip('${rot}', array[${id('Ben')}]);`);
task({ title: 'Katzenklo', emoji: '🐈', area: 'Bad', freq_unit: 'dauer', freq_n: 1, effort: 1, mode: 'frei' });
// Staubsaugen-Doppel loeschen (erste Fassung ohne assignee)
sql(`delete from public.hh_tasks where household_id = '${hid}' and title = 'Staubsaugen' and assignee is null`);
const sp = sql(als('Eric') + `select public.hh_machine_save('${hid}', null, 'Spülmaschine', '🍽️', 150, null);`);
sql(als('Eric') + `select public.hh_machine_save('${hid}', null, 'Waschmaschine', '🧺', 120, null);`);
sql(als('Eric') + `select public.hh_machine_tasks('${sp}', 0, true);`);
const m1 = sql(als('Eric') + `select public.hh_meal_save('${hid}', null, '{"name": "Spaghetti Bolognese", "emoji": "🍝"}');`);
const m2 = sql(als('Eric') + `select public.hh_meal_save('${hid}', null, '{"name": "Gemüsecurry", "emoji": "🍛"}');`);
sql(als('Eric') + `select public.hh_meal_days_set('${hid}', jsonb_build_array(jsonb_build_object('day', private.hh_today(), 'meal', '${m1}'), jsonb_build_object('day', private.hh_today() + 1, 'meal', '${m2}')));`);
console.log('WG Sonnenweg angelegt: ' + hid);
