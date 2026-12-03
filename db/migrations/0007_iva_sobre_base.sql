-- Precios: las tarifas anteriores (59,95 / 64,95 / 82,45 €) pasan a ser la base imponible y se añade el 21 % de IVA.
-- Precio final con IVA: 72,54 € (59,95 + 12,59), 78,59 € (64,95 + 13,64) y 99,76 € (82,45 + 17,31).
-- Solo cambia el precio de los turnos; las reservas ya hechas conservan el importe con el que se crearon.
update campaigns
   set price_tiers = '[{"from":"19:00","to":"19:45","price_cents":7254},{"from":"20:00","to":"21:45","price_cents":7859},{"from":"22:00","to":"23:45","price_cents":9976}]'::jsonb
 where price_tiers @> '[{"price_cents":5995}]'::jsonb
    or price_tiers @> '[{"price_cents":6495}]'::jsonb
    or price_tiers @> '[{"price_cents":8245}]'::jsonb;

update slots set price_cents = case price_cents when 5995 then 7254 when 6495 then 7859 when 8245 then 9976 end
 where price_cents in (5995, 6495, 8245);
