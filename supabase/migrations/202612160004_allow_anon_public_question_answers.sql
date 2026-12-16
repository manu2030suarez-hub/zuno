-- Allow logged-out visitors to read only answers explicitly marked public.
-- The function filters by q.is_public = true and exposes no private inbox data.
revoke all on function public.zuno_get_public_answers(text) from public;
grant execute on function public.zuno_get_public_answers(text) to anon, authenticated;
