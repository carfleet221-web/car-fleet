-- الإعداد الثاني (إضافة فقط): قائمة الأقسام للمالك، مع نسخة من رمز كل قسم يراها المالك فقط.
-- شغّل هذا الملف مرة واحدة بعد setup_once.sql. لا يحتوي على أي رمز أو رقم سري.

-- عمود يحفظ رمز القسم كما كُتب، ليعرضه المالك فقط.
alter table public.sections add column if not exists code_plain text;

-- تحديد أو تغيير رمز قسم: يحفظ المشفر والنص (للمالك فقط).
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
  update public.sections set code_hash = new_hash, code_plain = trim(p_code) where id = p_section;
  return found;
end;
$$;

-- قائمة كل الأقسام مع رموزها: للمالك فقط.
create or replace function public.fleet_list_sections(p_admin_pin text)
returns table (id text, name text, code text, staff_count bigint)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public.fleet_check_admin(p_admin_pin) then
    raise exception 'admin denied';
  end if;
  return query
    select s.id, s.name, s.code_plain,
           (select count(*) from public.section_staff ss where ss.section_id = s.id)
    from public.sections s
    order by s.created_at, s.name;
end;
$$;

-- قراءة بيانات أي قسم: للمالك فقط، بدون رمز القسم.
create or replace function public.fleet_owner_read(p_admin_pin text, p_section text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  d jsonb;
begin
  if not public.fleet_check_admin(p_admin_pin) then
    raise exception 'admin denied';
  end if;
  select data into d from public.fleet_state where id = p_section;
  return d;
end;
$$;

-- حفظ بيانات أي قسم: للمالك فقط.
create or replace function public.fleet_owner_write(p_admin_pin text, p_section text, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  n int;
begin
  if not public.fleet_check_admin(p_admin_pin) then
    raise exception 'admin denied';
  end if;
  update public.fleet_state set data = p_data, updated_at = now() where id = p_section;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- الصلاحيات: تُستدعى الدوال فقط.
revoke all on function public.fleet_set_section_code(text, text, text) from public;
revoke all on function public.fleet_list_sections(text) from public;
revoke all on function public.fleet_owner_read(text, text) from public;
revoke all on function public.fleet_owner_write(text, text, jsonb) from public;
grant execute on function public.fleet_set_section_code(text, text, text) to anon;
grant execute on function public.fleet_list_sections(text) to anon;
grant execute on function public.fleet_owner_read(text, text) to anon;
grant execute on function public.fleet_owner_write(text, text, jsonb) to anon;
