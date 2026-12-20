-- Allow pausing the shared simulation clock (speed = 0) across all screens.
alter table public.sim_clock drop constraint if exists sim_clock_speed_check;
alter table public.sim_clock add constraint sim_clock_speed_check check (speed >= 0 and speed <= 600);

create or replace function public.bk_set_sim(p_speed numeric, p_reset boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.sim_clock;
begin
  if p_speed is not null and (p_speed < 0 or p_speed > 600) then
    perform public.bk_fail('BK400', 'Speed must be between 0 (paused) and 600');
  end if;
  if p_reset then
    update public.sim_clock set real_anchor = now(), sim_anchor = now(), speed = coalesce(p_speed, speed) where id;
  else
    update public.sim_clock set sim_anchor = public.bk_now(), real_anchor = now(), speed = coalesce(p_speed, speed) where id;
  end if;
  select * into c from public.sim_clock;
  return jsonb_build_object('speed', c.speed, 'real_anchor', c.real_anchor, 'sim_anchor', c.sim_anchor, 'now', now());
end
$$;

revoke execute on function public.bk_set_sim(numeric, boolean) from public, anon, authenticated;
grant  execute on function public.bk_set_sim(numeric, boolean) to service_role;
