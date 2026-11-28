create or replace function public.get_party_answer_progress(
  p_room_id uuid,
  p_match_id text,
  p_round_id text,
  p_member_token text
)
returns table (
  member_count bigint,
  answer_count bigint,
  all_answered boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_token text := nullif(trim(p_member_token), '');
begin
  if not exists (
    select 1
    from public.party_rooms rooms
    where rooms.id = p_room_id
      and (rooms.visibility = 'public' or rooms.host_member_token = v_token)
  ) and not exists (
    select 1
    from public.party_room_members members
    where members.room_id = p_room_id and members.member_token = v_token
  ) then
    raise exception 'Access denied.' using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    count(*),
    count(answers.member_token),
    count(*) > 0 and count(answers.member_token) = count(*)
  from public.party_room_members members
  left join public.party_room_answers answers
    on answers.room_id = members.room_id
    and answers.member_token = members.member_token
    and answers.match_id = p_match_id
    and answers.round_id = p_round_id
  where members.room_id = p_room_id;
end;
$$;
