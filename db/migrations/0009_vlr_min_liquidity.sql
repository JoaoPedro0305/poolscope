-- Volume/liquidez só com liquidez verificável ≥ US$ 250 (mesmo limite do estado DRAINED).
-- Com liquidez residual a razão explodia (4,7 × 10¹⁴ num pool drenado a centavos).
do $$
declare d text;
begin
  d := pg_get_functiondef('refresh_pool_metrics()'::regprocedure);
  d := replace(d, 'case when m.l_q > 0 and m.l_vol is not null then m.l_vol / m.l_q end',
                  'case when m.l_q >= 250 and m.l_vol is not null then m.l_vol / m.l_q end');
  execute d;
end $$;
select refresh_pool_metrics();
