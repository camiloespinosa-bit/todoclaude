-- El Gimnasio del Cerebro: martes, jueves y viernes con la tarde corrida de 2 a 8 p.m.
-- (antes martes y jueves cerraban de 4 a 7 p.m. y el viernes de 3:30 a 4:30). El almuerzo de
-- 12 m. a 2 p.m. sigue cerrado.
delete from public.horario where dia_semana in (2, 4, 5);
insert into public.horario (dia_semana, inicio, fin) values
  (2, 360, 720), (2, 840, 1200),  -- martes: 6–12 y 2–8 p.m.
  (4, 360, 720), (4, 840, 1200),  -- jueves: 6–12 y 2–8 p.m.
  (5, 360, 720), (5, 840, 1200);  -- viernes: 6–12 y 2–8 p.m.

-- Para revisar: deben salir dos filas por día.
select dia_semana, inicio / 60 as desde, fin / 60 as hasta
from public.horario where dia_semana in (2, 4, 5) order by dia_semana, inicio;
