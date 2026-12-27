-- الإعداد لمرة واحدة فقط: إنشاء الجداول والدوال. لا يحتوي على أي رمز أو رقم سري.
-- الرموز والرقم السري للمسؤول تُضاف لاحقاً من داخل التطبيق، فلن تحتاج لتعديل هذا الملف.

create extension if not exists pgcrypto with schema extensions;

-- الأقسام: اسم كل قسم ورمزه المشفر (يبدأ فارغاً حتى يضيفه المسؤول من التطبيق).
create table if not exists public.sections (
  id text primary key,
  name text not null,
  code_hash text unique,
  created_at timestamptz not null default now()
);
alter table public.sections enable row level security;

-- ربط كل رقم وظيفي بقسمه.
create table if not exists public.section_staff (
  staff_no text primary key,
  section_id text not null references public.sections(id) on delete cascade
);
alter table public.section_staff enable row level security;

-- الرقم السري للمسؤول (يبدأ فارغاً ويُحدد من التطبيق أول مرة).
create table if not exists public.app_admin (
  id int primary key default 1,
  pin_hash text,
  constraint app_admin_single_row check (id = 1)
);
alter table public.app_admin enable row level security;
insert into public.app_admin (id, pin_hash) values (1, null) on conflict (id) do nothing;

-- قسم السيارات الحالي (main) بدون رمز بعد.
insert into public.sections (id, name, code_hash) values ('main', 'سيارات القسم', null)
on conflict (id) do nothing;

-- التحقق من رمز القسم.
create or replace function public.fleet_check(p_section text, p_code text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1 from public.sections
    where id = p_section and code_hash is not null
      and code_hash = encode(extensions.digest(p_code, 'sha256'), 'hex')
  );
$$;

-- التحقق من الرقم السري للمسؤول.
create or replace function public.fleet_check_admin(p_pin text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1 from public.app_admin
    where id = 1 and pin_hash is not null
      and pin_hash = encode(extensions.digest(p_pin, 'sha256'), 'hex')
  );
$$;

-- تحديد الرقم السري للمسؤول: أول مرة بدون رقم قديم، وبعدها يلزم الرقم القديم لتغييره.
create or replace function public.fleet_set_admin_pin(p_old_pin text, p_new_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_new_pin is null or length(trim(p_new_pin)) < 4 then
    raise exception 'pin too short';
  end if;
  if exists (select 1 from public.app_admin where id = 1 and pin_hash is not null) then
    if not public.fleet_check_admin(p_old_pin) then
      raise exception 'admin denied';
    end if;
  end if;
  update public.app_admin
    set pin_hash = encode(extensions.digest(trim(p_new_pin), 'sha256'), 'hex')
    where id = 1;
  return true;
end;
$$;

-- تحديد أو تغيير رمز قسم، ولا يتكرر الرمز مع قسم آخر.
create or replace function public.fleet_set_section_code(p_admin_pin text, p_section text, p_code text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  new_hash text;
begin
  if not public.fleet_check_admin(p_admin_pin) then
    raise exception 'admin denied';
  end if;
  if p_code is null or length(trim(p_code)) < 4 then
    raise exception 'code too short';
  end if;
  new_hash := encode(extensions.digest(trim(p_code), 'sha256'), 'hex');
  if exists (select 1 from public.sections where code_hash = new_hash and id <> p_section) then
    raise exception 'code already used';
  end if;
  update public.sections set code_hash = new_hash where id = p_section;
  return found;
end;
$$;

-- دخول الموظف: يتأكد أن الرمز هو رمز قسم رقمه الوظيفي، ويعيد اسم القسم.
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

-- إنشاء قسم جديد مع أرقامه الوظيفية وبيانات فارغة. يحتاج الرقم السري للمسؤول.
-- p_staff مثال: '["27447","69302"]'
create or replace function public.fleet_create_section(p_admin_pin text, p_name text, p_staff jsonb)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  new_id text;
  staff text;
begin
  if not public.fleet_check_admin(p_admin_pin) then
    raise exception 'admin denied';
  end if;
  if p_name is null or trim(p_name) = '' then
    raise exception 'name is required';
  end if;
  new_id := 'sec_' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
  insert into public.sections (id, name, code_hash) values (new_id, trim(p_name), null);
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
revoke all on function public.fleet_check_admin(text) from public;
revoke all on function public.fleet_set_admin_pin(text, text) from public;
revoke all on function public.fleet_set_section_code(text, text, text) from public;
revoke all on function public.fleet_login(text, text) from public;
revoke all on function public.fleet_read(text, text) from public;
revoke all on function public.fleet_write(text, text, jsonb) from public;
revoke all on function public.fleet_create_section(text, text, jsonb) from public;
grant execute on function public.fleet_set_admin_pin(text, text) to anon;
grant execute on function public.fleet_set_section_code(text, text, text) to anon;
grant execute on function public.fleet_login(text, text) to anon;
grant execute on function public.fleet_read(text, text) to anon;
grant execute on function public.fleet_write(text, text, jsonb) to anon;
grant execute on function public.fleet_create_section(text, text, jsonb) to anon;
