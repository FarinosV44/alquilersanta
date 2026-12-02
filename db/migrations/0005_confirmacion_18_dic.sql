-- La pre-reserva se confirma y se paga el 18 de diciembre; desde ese día la reserva no se puede anular.
alter table campaigns alter column decision_date set default date '2026-12-18';
update campaigns set decision_date = date '2026-12-18' where decision_date = date '2026-12-15';
