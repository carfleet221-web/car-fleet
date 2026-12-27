-- المرحلة الأولى: جدول صلاحيات الأقسام ودوال قراءة وكتابة محمية.
-- هذا الملف إضافي فقط: لا يحذف السياسة المفتوحة الحالية، فالتطبيق الحالي يبقى يعمل كما هو.
-- قبل التشغيل: استبدل REPLACE_WITH_YOUR_CODE برمز تختاره أنت للقسم (احفظه عندك).

create extension if not exists pgcrypto with schema extensions;

-- جدول الرموز: لا توجد له أي سياسة، فلا يستطيع المتصفح قراءته أو تعديله مباشرة.
create table if not exists public.fleet_access (
  section_id text primary key,
  code_hash text not null,
  role text not null default 'section'
);
alter table public.fleet_access enable row level security;

-- رمز قسم السيارات الحالي (main). عدّل الرمز ثم شغّل هذا السطر مرة واحدة.
insert into public.fleet_access (section_id, code_hash)
values ('main', encode(extensions.digest('REPLACE_WITH_YOUR_CODE', 'sha256'), 'hex'))
on conflict (section_id) do nothing;

-- قراءة بيانات القسم بعد التحقق من الرمز.
create or replace function public.fleet_read(p_section text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  h text;
  d jsonb;
begin
  select code_hash into h from public.fleet_access where section_id = p_section;
  if h is null or h <> encode(extensions.digest(p_code, 'sha256'), 'hex') then
    raise exception 'access denied';
  end if;
  select data into d from public.fleet_state where id = p_section;
  return d;
end;
$$;

-- حفظ بيانات القسم بعد التحقق من الرمز.
create or replace function public.fleet_write(p_section text, p_code text, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  h text;
  n int;
begin
  select code_hash into h from public.fleet_access where section_id = p_section;
  if h is null or h <> encode(extensions.digest(p_code, 'sha256'), 'hex') then
    raise exception 'access denied';
  end if;
  update public.fleet_state set data = p_data, updated_at = now() where id = p_section;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke all on function public.fleet_read(text, text) from public;
grant execute on function public.fleet_read(text, text) to anon;
revoke all on function public.fleet_write(text, text, jsonb) from public;
grant execute on function public.fleet_write(text, text, jsonb) to anon;
