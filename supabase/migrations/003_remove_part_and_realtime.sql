-- Migration 003: Atomic mechanic_remove_part RPC + Realtime on services and price_override_logs

create or replace function public.mechanic_remove_part(
  p_booking_part_id bigint
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_part record;
  v_booking record;
  v_parts_total numeric(12,0);
  v_grand_total numeric(12,0);
  v_remaining numeric(12,0);
begin
  select * into v_part from public.booking_parts where id = p_booking_part_id for update;
  if not found then
    raise exception 'Data pengambilan suku cadang tidak ditemukan';
  end if;

  select * into v_booking from public.bookings where id = v_part.booking_id for update;
  if not found then
    raise exception 'Data booking tidak ditemukan';
  end if;

  update public.inventory_items
  set stock = stock + v_part.qty
  where id = v_part.item_id;

  delete from public.booking_parts where id = p_booking_part_id;

  select coalesce(sum(subtotal), 0) into v_parts_total
  from public.booking_parts
  where booking_id = v_part.booking_id;

  v_grand_total := v_booking.final_service_fee + v_parts_total;
  v_remaining := greatest(0, v_grand_total - (case when v_booking.dp_paid then v_booking.dp_amount else 0 end));

  update public.bookings
  set parts_total = v_parts_total,
      grand_total = v_grand_total,
      remaining_due = v_remaining
  where id = v_part.booking_id;

  return jsonb_build_object(
    'deleted_part_id', p_booking_part_id,
    'restored_qty', v_part.qty,
    'parts_total', v_parts_total,
    'grand_total', v_grand_total,
    'remaining_due', v_remaining
  );
end;
$$;

alter publication supabase_realtime add table public.services, public.price_override_logs;
