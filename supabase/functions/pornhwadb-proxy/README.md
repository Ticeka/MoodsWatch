Deploy the function and set `PORNHWADB_API_KEY` from an ignored file containing just that secret.

```bash
supabase functions deploy pornhwadb-proxy
supabase secrets set --env-file path/to/pornhwadb.env
```

The handler checks the caller through `is_staff_user` and allows admins and editors. It sends the server secret to PornhwaDB in the `X-API-Key` header. Gateway JWT verification is disabled for this function in `supabase/config.toml` so the handler performs the check for every request.

Open Admin → Fetch → 18+ Manhwa and select Fetch. The default reads recently updated titles across all statuses, with three pages of 25 results and duplicates skipped.
