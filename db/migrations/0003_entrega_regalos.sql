-- Entrega de regalos en mano el mismo día 24, justo antes de la visita (sin recogida previa).
alter table booking_private
  add column handover_point text not null default 'puerta' check (handover_point in ('puerta','portal','calle','otro')),
  add column handover_notes text,
  add column gift_count integer check (gift_count between 1 and 40);
