-- ====================================================================
-- MIGRATION: third way to unlock the app ("phone lock") + make the face
-- enrolment save work with the student_biometrics table.
--
-- Run AFTER 20261120090000_fingerprint_enrolment.sql.
--
-- Methods now recorded per student:
--   fingerprint  - phone fingerprint (strict, no PIN fallback)
--   face         - face photo captured at sign-up (teammate's work)
--   device_lock  - the phone's own screen lock (PIN / pattern / password)
--
-- Nothing secret is stored: the phone's lock code and fingerprints never
-- leave the phone. We only record WHICH method the student registered.
-- ====================================================================

-- 1. Allow the new method, make device id optional, add the face columns
--    that faceService.ts writes.
alter table public.student_biometrics drop constraint if exists student_biometrics_method_check;
alter table public.student_biometrics
  add constraint student_biometrics_method_check check (method in ('fingerprint', 'face', 'device_lock'));

alter table public.student_biometrics alter column device_id drop not null;
alter table public.student_biometrics add column if not exists face_image_path text;
alter table public.student_biometrics add column if not exists face_enrolled_at timestamptz;

-- 2. enroll_unlock_method: record the method a student chose (fingerprint or device_lock).
create or replace function public.enroll_unlock_method(p_device_id text, p_method text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_student text;
  v_role text;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if p_method not in ('fingerprint', 'face', 'device_lock') then raise exception 'INVALID_METHOD'; end if;

  select linked_student_id, role into v_student, v_role from user_profiles where id = v_uid;
  if v_student is null or v_role <> 'student' then raise exception 'NOT_STUDENT'; end if;

  insert into student_biometrics (student_id, method, device_id)
  values (v_student, p_method, nullif(trim(coalesce(p_device_id, '')), ''))
  on conflict (student_id) do update
    set method             = excluded.method,
        device_id          = excluded.device_id,
        reenrol_count      = student_biometrics.reenrol_count + 1,
        last_reenrolled_at = now();

  return jsonb_build_object('enrolled', true, 'method', p_method);
end; $$;

-- 3. Keep the old name working (the app already calls enroll_fingerprint).
create or replace function public.enroll_fingerprint(p_device_id text, p_method text default 'fingerprint')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return public.enroll_unlock_method(p_device_id, p_method);
end; $$;

-- 4. save_face_enrolment: students can't write to student_biometrics directly (RLS),
--    so the face photo path is saved through this function instead.
--    It never changes the unlock method of a student who already has one.
create or replace function public.save_face_enrolment(p_path text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_student text;
  v_role text;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if p_path is null or length(trim(p_path)) = 0 then raise exception 'PATH_REQUIRED'; end if;

  select linked_student_id, role into v_student, v_role from user_profiles where id = v_uid;
  if v_student is null or v_role <> 'student' then raise exception 'NOT_STUDENT'; end if;

  insert into student_biometrics (student_id, method, face_image_path, face_enrolled_at)
  values (v_student, 'face', p_path, now())
  on conflict (student_id) do update
    set face_image_path = excluded.face_image_path,
        face_enrolled_at = now();

  return jsonb_build_object('saved', true);
end; $$;

-- 5. get_my_fingerprint_status: now also says whether a face is registered.
create or replace function public.get_my_fingerprint_status()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_student text;
  v_enrol student_biometrics%rowtype;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select linked_student_id into v_student from user_profiles where id = v_uid;
  if v_student is null then raise exception 'NOT_STUDENT'; end if;

  select * into v_enrol from student_biometrics where student_id = v_student;
  if not found then
    return jsonb_build_object('enrolled', false);
  end if;

  return jsonb_build_object(
    'enrolled', true,
    'method', v_enrol.method,
    'face_enrolled', v_enrol.face_image_path is not null,
    'enrolled_at', v_enrol.enrolled_at);
end; $$;

revoke all on function public.enroll_unlock_method(text, text) from public, anon;
revoke all on function public.enroll_fingerprint(text, text) from public, anon;
revoke all on function public.save_face_enrolment(text) from public, anon;
revoke all on function public.get_my_fingerprint_status() from public, anon;
grant execute on function public.enroll_unlock_method(text, text) to authenticated;
grant execute on function public.enroll_fingerprint(text, text) to authenticated;
grant execute on function public.save_face_enrolment(text) to authenticated;
grant execute on function public.get_my_fingerprint_status() to authenticated;
