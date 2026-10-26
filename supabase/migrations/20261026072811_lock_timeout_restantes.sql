-- lock_timeout nas funções da API que travam linha e ainda não o tinham (Dia 5, revisão do banco; v2.0 BD-05).
--
-- Sem ele, uma função que trava o perfil, o upload ou o convite (`for update`) espera a trava pelo tempo que for,
-- segurando a conexão do pool num pico. Com 2 s, a espera longa vira o SQLSTATE 55P03, que o serviço já traduz para
-- `tente_novamente` (mapaSql). Só muda o tempo de espera: nenhuma regra muda. As funções auxiliares de `private`
-- herdam o valor de quem as chama, e os jobs usam `skip locked`. O 000_invariantes passa a exigir o parâmetro.
alter function public.accept_terms(uuid, uuid, text) set lock_timeout = '2s';
alter function public.consent_set(uuid, uuid, boolean, text) set lock_timeout = '2s';
alter function public.create_profile(uuid, uuid, text, text, text, date, text, text) set lock_timeout = '2s';
alter function public.lgpd_request_create(uuid, uuid, text) set lock_timeout = '2s';
alter function public.register_receipt_photo(uuid, uuid, uuid, integer, integer, integer, text, text) set lock_timeout = '2s';
alter function public.reject_upload(uuid, uuid, uuid, text) set lock_timeout = '2s';
alter function public.signup_pending_status(text, boolean) set lock_timeout = '2s';
alter function public.staff_activate(uuid, uuid) set lock_timeout = '2s';
alter function public.staff_invite(uuid, uuid, uuid, text, text, text) set lock_timeout = '2s';
