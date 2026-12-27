-- المرحلة الثانية: أقسام متعددة. كل قسم له رمز خاص، والموظف يُربط برقمه الوظيفي بقسمه.
-- هذا الملف لم يُشغَّل بعد، ويُشغَّل بعد نجاح المرحلة الأولى.
-- قبل التشغيل: استبدل REPLACE_WITH_OWNER_PIN برقم سري للمسؤول تحفظه عندك.

create extension if not exists pgcrypto with schema extensions;

-- الأقسام: اسم كل قسم، ورمزه مخزن بشكل مشفر ولا يتكرر.
create table if not exists public.sections (
  id text primary key,
  name text not null,
  code_hash text not null unique,
  created_at timestamptz not null default now()
);
alter table public.sections enable row level security;

-- ربط كل رقم وظيفي بقسمه. الرقم الوظيفي لا يتكرر في أكثر من قسم.
create table if not exists public.section_staff (
  staff_no text primary key,
  section_id text not null references public.sections(id) on delete cascade
);
alter table public.section_staff enable row level security;

-- رقم سري للمسؤول (المالك) لإضافة الأقسام من التطبيق.
create table if not exists public.app_admin (
  id int primary key default 1,
  pin_hash text not null,
  constraint app_admin_single_row check (id = 1)
);
alter table public.app_admin enable row level security;

-- رقم السر للمسؤول: استبدل القيمة ثم شغّل السطر مرة واحدة.
insert into public.app_admin (id, pin_hash)
values (1, encode(extensions.digest('REPLACE_WITH_OWNER_PIN', 'sha256'), 'hex'))
on conflict (id) do nothing;

-- نقل قسم السيارات الحالي (main) من جدول الرموز في المرحلة الأولى.
insert into public.sections (id, name, code_hash)
select 'main', 'سيارات القسم', code_hash from public.fleet_access where section_id = 'main'
on conflict (id) do nothing;

-- تحقق من رمز القسم.
create or replace function public.fleet_check(p_section text, p_code text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1 from public.sections
    where id = p_section and code_hash = encode(extensions.digest(p_code, 'sha256'), 'hex')
  );
$$;

-- دخول الموظف مرة واحدة على الجهاز: يتأكد أن الرمز هو رمز قسم هذا الرقم الوظيفي.
create or replace function public.fleet_login(p_staff text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  s text;
begin
  select section_id into s from public.section_staff where staff_no = p_staff;
  if s is null or not public.fleet_check(s, p_code) then
    raise exception 'access denied';
  end if;
  return (select jsonb_build_object('section', id, 'name', name) from public.sections where id = s);
end;
$$;

-- قراءة بيانات القسم بعد التحقق من رمزه.
create or replace function public.fleet_read(p_section text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  d jsonb;
begin
  if not public.fleet_check(p_section, p_code) then
    raise exception 'access denied';
  end if;
  select data into d from public.fleet_state where id = p_section;
  return d;
end;
$$;

-- حفظ بيانات القسم بعد التحقق من رمزه.
create or replace function public.fleet_write(p_section text, p_code text, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  n int;
begin
  if not public.fleet_check(p_section, p_code) then
    raise exception 'access denied';
  end if;
  update public.fleet_state set data = p_data, updated_at = now() where id = p_section;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- إنشاء قسم جديد مع أرقامه الوظيفية. يحتاج رقم سر المسؤول.
-- p_staff مثال: '["27447","69302"]'
create or replace function public.fleet_create_section(p_admin_pin text, p_name text, p_code text, p_staff jsonb)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  ok boolean;
  new_id text;
  staff text;
begin
  select exists (select 1 from public.app_admin where pin_hash = encode(extensions.digest(p_admin_pin, 'sha256'), 'hex'))
    into ok;
  if not ok then
    raise exception 'admin denied';
  end if;
  if p_name is null or trim(p_name) = '' or p_code is null or trim(p_code) = '' then
    raise exception 'name and code are required';
  end if;
  new_id := 'sec_' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
  insert into public.sections (id, name, code_hash)
  values (new_id, trim(p_name), encode(extensions.digest(trim(p_code), 'sha256'), 'hex'));
  for staff in select jsonb_array_elements_text(p_staff) loop
    insert into public.section_staff (staff_no, section_id) values (staff, new_id);
  end loop;
  insert into public.fleet_state (id, data, updated_at) values (new_id, '{}'::jsonb, now());
  return new_id;
end;
$$;

-- الصلاحيات: لا يقرأ المتصفح الجداول مباشرة، وتُستدعى الدوال فقط.
revoke all on public.sections, public.section_staff, public.app_admin from anon;
revoke all on function public.fleet_check(text, text) from public;
revoke all on function public.fleet_login(text, text) from public;
revoke all on function public.fleet_read(text, text) from public;
revoke all on function public.fleet_write(text, text, jsonb) from public;
revoke all on function public.fleet_create_section(text, text, text, jsonb) from public;
grant execute on function public.fleet_login(text, text) to anon;
grant execute on function public.fleet_read(text, text) to anon;
grant execute on function public.fleet_write(text, text, jsonb) to anon;
grant execute on function public.fleet_create_section(text, text, text, jsonb) to anon;
