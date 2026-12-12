import { getCurrentUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { signedFileUrl } from "@/lib/services/client-collab";
import { uuidSchema } from "@/lib/validation/shared";

// Opens an uploaded document. Works for agency staff and for the brand's
// client users alike: RLS decides who may see the file, and the link it
// sends you to expires after two minutes.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return new Response("Not found", { status: 404 });
  if (!(await getCurrentUser())) return new Response("Please sign in again.", { status: 401 });
  const url = await signedFileUrl(await createClient(), id);
  if (!url) return new Response("File not found, or you don't have access to it.", { status: 404 });
  return Response.redirect(url, 303);
}
