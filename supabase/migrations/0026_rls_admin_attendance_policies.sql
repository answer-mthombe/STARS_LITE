
-- =========================================================
-- STARS: ROW LEVEL SECURITY POLICIES
-- =========================================================

-- 1. HELPER FUNCTION: GET CURRENT USER ROLE
-- =========================================================

create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.user_profiles
  where id = auth.uid()
  limit 1;
$$;


-- =========================================================
-- 2. ENABLE ROW LEVEL SECURITY
-- =========================================================

alter table public.departments enable row level security;
alter table public.students enable row level security;
alter table public.modules enable row level security;
alter table public.lecturers enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_sessions enable row level security;


-- =========================================================
-- 3. REMOVE EXISTING POLICIES
-- Allows this script to be safely executed again.
-- =========================================================

drop policy if exists "Anyone authenticated can view departments"
  on public.departments;

drop policy if exists "Admin: All access to students"
  on public.students;

drop policy if exists "Admin: All access to modules"
  on public.modules;

drop policy if exists "Admin: All access to lecturers"
  on public.lecturers;

drop policy if exists "Admin: All access to attendance records"
  on public.attendance_records;

drop policy if exists "Admin: All access to sessions"
  on public.attendance_sessions;

drop policy if exists "Student: Read active sessions"
  on public.attendance_sessions;


-- =========================================================
-- 4. DEPARTMENTS TABLE
-- =========================================================

create policy "Anyone authenticated can view departments"
on public.departments
for select
to authenticated
using (true);


-- =========================================================
-- 5. STUDENTS TABLE
-- =========================================================

create policy "Admin: All access to students"
on public.students
for all
to authenticated
using (
  public.current_profile_role() = 'admin'
)
with check (
  public.current_profile_role() = 'admin'
);


-- =========================================================
-- 6. MODULES TABLE
-- =========================================================

create policy "Admin: All access to modules"
on public.modules
for all
to authenticated
using (
  public.current_profile_role() = 'admin'
)
with check (
  public.current_profile_role() = 'admin'
);


-- =========================================================
-- 7. LECTURERS TABLE
-- Required for Admin lecturer listing and assignments.
-- =========================================================

create policy "Admin: All access to lecturers"
on public.lecturers
for all
to authenticated
using (
  public.current_profile_role() = 'admin'
)
with check (
  public.current_profile_role() = 'admin'
);


-- =========================================================
-- 8. ATTENDANCE RECORDS TABLE
-- =========================================================

create policy "Admin: All access to attendance records"
on public.attendance_records
for all
to authenticated
using (
  public.current_profile_role() = 'admin'
)
with check (
  public.current_profile_role() = 'admin'
);


-- =========================================================
-- 9. ATTENDANCE SESSIONS TABLE
-- =========================================================

create policy "Admin: All access to sessions"
on public.attendance_sessions
for all
to authenticated
using (
  public.current_profile_role() = 'admin'
)
with check (
  public.current_profile_role() = 'admin'
);


-- Students can only read active attendance sessions.
create policy "Student: Read active sessions"
on public.attendance_sessions
for select
to authenticated
using (
  public.current_profile_role() = 'student'
  and active = true
);


-- =========================================================
-- END OF STARS RLS POLICIES
-- =========================================================
