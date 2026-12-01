-- ====================================================================
-- MIGRATION: "Lost phone" proxy attendance, approved by the lecturer
--
-- A present classmate submits the student number of a student who has lost
-- their phone. The lecturer sees the request on the live screen and approves
-- or rejects it. Only on approval does the student appear present.
--
-- Safeguards (all enforced here on the server, not in the app):
--   * the requester must be enrolled AND already present in this session
--   * the person named must be enrolled in the module and not already present
--   * a student cannot request for themselves
--   * at most 2 requests per requester per session
--   * only one open/approved request per person per session
--   * only the session's own lecturer (or tutor who started it, or admin) can decide
--   * the session must still be running when the lecturer approves
--   * every request is kept (who asked, who approved, when) as an audit trail
-- ====================================================================

create table if not exists public.proxy_attendance_requests (
  id                      uuid primary key default gen_random_uuid(),
  session_id              text not null references public.attendance_sessions(id) on delete cascade,
  target_student_id       text not null references public.students(id) on delete cascade,
  requested_by_student_id text not null references public.students(id) on delete cascade,
  reason                  text not null default 'Lost phone',
  status                  text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at            timestamptz not null default now(),
  decided_by              text,
  decided_at              timestamptz
);

-- One pending-or-approved request per person per session (a rejected one may be re-requested).
create unique index if not exists proxy_requests_one_open_per_target
  on public.proxy_attendance_requests (session_id, target_student_id)
  where status in ('pending', 'approved');

create index if not exists proxy_requests_session_idx
  on public.proxy_attendance_requests (session_id);

-- Nobody reads or writes this table directly. Everything goes through the functions below.
alter table public.proxy_attendance_requests enable row level security;
revoke all on table public.proxy_attendance_requests from anon, authenticated;

-- ---------- 1. A present classmate asks for someone to be marked present ----------
create or replace function public.request_proxy_attendance(
  p_session_id text, p_student_number text, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me text;
  v_role text;
  v_sess attendance_sessions%rowtype;
  v_target text;
  v_last_event text;
  v_id uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;

  select linked_student_id, role into v_me, v_role from user_profiles where id = v_uid;
  if v_me is null or v_role <> 'student' then raise exception 'NOT_STUDENT'; end if;

  select * into v_sess from attendance_sessions where id = p_session_id;
  if not found or coalesce(v_sess.is_active, true) = false or coalesce(v_sess.active, true) = false
     or now() >= v_sess.expires_at then raise exception 'SESSION_INACTIVE'; end if;

  -- the requester must be in this class and already marked present
  if not exists (select 1 from modules m where m.id = v_sess.module_id and m.enrolled_students ? v_me)
    then raise exception 'NOT_ENROLLED'; end if;

  select event_type into v_last_event
    from attendance_events where session_id = p_session_id and student_id = v_me
    order by timestamp desc limit 1;
  if v_last_event is null or v_last_event not in ('check_in', 're_entry', 'break_end')
    then raise exception 'REQUESTER_NOT_PRESENT'; end if;

  -- find the student by number; same error whether they don't exist or aren't in this module
  select s.id into v_target from students s where s.student_number = trim(p_student_number) limit 1;
  if v_target is null
     or not exists (select 1 from modules m where m.id = v_sess.module_id and m.enrolled_students ? v_target)
    then raise exception 'STUDENT_NOT_IN_CLASS'; end if;

  if v_target = v_me then raise exception 'CANNOT_REQUEST_SELF'; end if;

  if exists (select 1 from attendance_events
             where session_id = p_session_id and student_id = v_target
               and event_type in ('check_in', 're_entry', 'break_end'))
    then raise exception 'ALREADY_PRESENT'; end if;

  if (select count(*) from proxy_attendance_requests
      where session_id = p_session_id and requested_by_student_id = v_me) >= 2
    then raise exception 'REQUEST_LIMIT'; end if;

  insert into proxy_attendance_requests (session_id, target_student_id, requested_by_student_id, reason)
  values (p_session_id, v_target, v_me, coalesce(nullif(trim(p_reason), ''), 'Lost phone'))
  returning id into v_id;

  return jsonb_build_object('request_id', v_id, 'status', 'pending');
exception
  when unique_violation then raise exception 'ALREADY_REQUESTED';
end; $$;

-- ---------- 2. The requester sees the state of their own requests ----------
create or replace function public.list_my_proxy_requests(p_session_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me text;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select linked_student_id into v_me from user_profiles where id = v_uid;
  if v_me is null then raise exception 'NOT_STUDENT'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id,
             'student_number', s.student_number,
             'status', r.status,
             'requested_at', r.requested_at) order by r.requested_at desc)
    from proxy_attendance_requests r
    join students s on s.id = r.target_student_id
    where r.session_id = p_session_id and r.requested_by_student_id = v_me
  ), '[]'::jsonb);
end; $$;

-- ---------- 3. The lecturer sees every request for their session ----------
create or replace function public.list_proxy_requests(p_session_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_person text;
  v_role text;
  v_sess attendance_sessions%rowtype;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select linked_person_id, role into v_person, v_role from user_profiles where id = v_uid;
  select * into v_sess from attendance_sessions where id = p_session_id;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  if not (v_sess.lecturer_id = v_person or v_sess.started_by_id = v_person or v_role = 'admin')
    then raise exception 'NOT_AUTHORIZED'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id,
             'status', r.status,
             'reason', r.reason,
             'requested_at', r.requested_at,
             'decided_at', r.decided_at,
             'target_name', t.full_name,
             'target_number', t.student_number,
             'requested_by_name', q.full_name,
             'requested_by_number', q.student_number) order by r.requested_at desc)
    from proxy_attendance_requests r
    join students t on t.id = r.target_student_id
    join students q on q.id = r.requested_by_student_id
    where r.session_id = p_session_id
  ), '[]'::jsonb);
end; $$;

-- ---------- 4. The lecturer approves or rejects ----------
create or replace function public.decide_proxy_request(p_request_id uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_person text;
  v_role text;
  v_req proxy_attendance_requests%rowtype;
  v_sess attendance_sessions%rowtype;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select linked_person_id, role into v_person, v_role from user_profiles where id = v_uid;

  select * into v_req from proxy_attendance_requests where id = p_request_id for update;
  if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
  if v_req.status <> 'pending' then raise exception 'ALREADY_DECIDED'; end if;

  select * into v_sess from attendance_sessions where id = v_req.session_id;
  if not (v_sess.lecturer_id = v_person or v_sess.started_by_id = v_person or v_role = 'admin')
    then raise exception 'NOT_AUTHORIZED'; end if;

  if p_approve then
    if coalesce(v_sess.is_active, true) = false or coalesce(v_sess.active, true) = false
       or now() >= v_sess.expires_at then raise exception 'SESSION_INACTIVE'; end if;

    if exists (select 1 from attendance_events
               where session_id = v_req.session_id and student_id = v_req.target_student_id
                 and event_type in ('check_in', 're_entry', 'break_end'))
      then raise exception 'ALREADY_PRESENT'; end if;

    -- the student now shows as present, exactly like a normal Bluetooth check-in
    insert into attendance_events (session_id, student_id, event_type, rssi_value, timestamp)
    values (v_req.session_id, v_req.target_student_id, 'check_in', null, now());
  end if;

  update proxy_attendance_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = v_person,
         decided_at = now()
   where id = p_request_id;

  return jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end);
end; $$;

revoke all on function public.request_proxy_attendance(text, text, text) from public, anon;
revoke all on function public.list_my_proxy_requests(text) from public, anon;
revoke all on function public.list_proxy_requests(text) from public, anon;
revoke all on function public.decide_proxy_request(uuid, boolean) from public, anon;
grant execute on function public.request_proxy_attendance(text, text, text) to authenticated;
grant execute on function public.list_my_proxy_requests(text) to authenticated;
grant execute on function public.list_proxy_requests(text) to authenticated;
grant execute on function public.decide_proxy_request(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
