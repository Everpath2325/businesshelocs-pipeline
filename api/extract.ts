/**
 * POST /api/extract   { storage_path }  ->  { extract: ApplicationExtract }
 *
 * PLACEHOLDER — the application reader is not enabled yet. This endpoint
 * answers 501 so the app shows "not turned on" instead of failing.
 *
 * To turn it on later:
 *   1. Verify the caller (Authorization: Bearer <supabase access token>)
 *      with supabase.auth.getUser(token); allow roles admin / loa / broker.
 *   2. Check the caller may read `storage_path` (brokers: their own folder),
 *      then download it from the private `applications` bucket with the
 *      service-role client.
 *   3. Send the file to the reader (e.g. Claude with a PDF/image document
 *      block and a forced tool call whose schema is ApplicationExtract),
 *      including every rule in READER_RULES (src/lib/applicationReader.ts).
 *   4. Return { extract }. The browser runs extractToDealFields(), which
 *      enforces home-address-only and strips SSNs/DOBs/account numbers again.
 *   5. Set VITE_APP_READER_ENABLED=true (and the reader's API key) in Vercel.
 * Don't store the raw model output; only the mapped fields are saved.
 */
export default function handler(_req: any, res: any) {
  res.status(501).json({ error: 'Automatic application reading isn’t turned on yet.' });
}
