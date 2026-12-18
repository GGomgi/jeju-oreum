-- 오늘, 제주: Supabase 표와 접근 규칙(RLS)
-- 쓰는 법: Supabase 대시보드 → SQL Editor → 새 쿼리에 이 파일 전체를 붙여 넣고 Run.
-- 비밀번호는 Supabase Auth(auth.users)가 bcrypt 해시로만 저장한다. 이 파일의 표에는 비밀번호도 이메일도 없다.
-- 다시 실행해도 괜찮게 만들었다 (이미 있으면 덮어쓰거나 건너뛴다).

-- ───────── 1) 표 ─────────
-- profiles: 아이디(username). 가입하면 아래 트리거가 자동으로 만든다 (화면 코드는 넣지 못한다).
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique check (username ~ '^[a-z0-9_]{4,20}$'),
  created_at  timestamptz not null default now()
);

-- records: 로그인한 사람이 남긴 기록(정한 코스 'fixed', 취향 'prefs')
create table if not exists public.records (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('fixed', 'prefs')),
  data        jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) <= 2000),
  created_at  timestamptz not null default now()
);
create index if not exists records_user_created on public.records (user_id, created_at desc);

-- ───────── 2) 가입하면 아이디(profiles)를 자동으로 만든다 ─────────
-- 로그인용 이메일은 앱이 '아이디@users.invalid' 로 만들어 보내므로, 앞부분이 곧 아이디다.
-- 아이디 규칙(영소문자·숫자·_ 4~20자)이 어긋나면 insert가 실패해서 가입 자체가 거절된다.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username) values (new.id, split_part(new.email, '@', 1));
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────── 3) 한 사람당 기록은 최근 50개까지 ─────────
create or replace function public.trim_records() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.records
   where user_id = new.user_id
     and id in (select id from public.records where user_id = new.user_id
                order by created_at desc, id desc offset 50);
  return null;
end $$;
revoke all on function public.trim_records() from public, anon, authenticated;

drop trigger if exists records_trim on public.records;
create trigger records_trim after insert on public.records
  for each row execute function public.trim_records();

-- ───────── 4) 접근 규칙 ─────────
-- 먼저 모든 권한을 걷고, 필요한 것만 로그인한 사람(authenticated)에게 준다. 로그인 안 한 사람(anon)은 아무것도 못 한다.
revoke all on public.profiles from anon, authenticated;
revoke all on public.records  from anon, authenticated;
grant select                 on public.profiles to authenticated;
grant select, insert, delete on public.records  to authenticated;

alter table public.profiles enable row level security;
alter table public.records  enable row level security;

-- profiles: 내 것만 본다. 넣기·고치기·지우기는 못 한다 (가입 때 트리거가 만든다).
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));

-- records: 내 것만 보고, 내 것으로만 넣고, 내 것만 지운다. 고치기는 규칙이 없으니 못 한다.
drop policy if exists records_select_own on public.records;
create policy records_select_own on public.records
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists records_insert_own on public.records;
create policy records_insert_own on public.records
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists records_delete_own on public.records;
create policy records_delete_own on public.records
  for delete to authenticated using (user_id = (select auth.uid()));
