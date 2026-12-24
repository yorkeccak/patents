import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { NextResponse } from 'next/server'
import { getSafeRedirectPath } from '@/lib/safe-redirect';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = getSafeRedirectPath(searchParams.get('next'), origin)

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    const { data: { user } } = error
      ? { data: { user: null } }
      : await supabase.auth.getUser()

    if (user) {
      // Only id and email are sent: a new row gets the default subscription
      // values and an existing row keeps its own.
      try {
        const { error: profileError } = await createAdminClient()
          .from('users')
          .upsert({ id: user.id, email: user.email }, { onConflict: 'id' });

        if (profileError) {
          console.error('[Auth Callback] Profile update error:', profileError);
        }
      } catch (profileError) {
        console.error('[Auth Callback] Profile update error:', profileError);
      }

      // Success - redirect to app
      return NextResponse.redirect(`${origin}${next}`)
    }
  }

  // OAuth failed - redirect with error
  console.error('[Auth Callback] OAuth failed or no code provided');
  return NextResponse.redirect(`${origin}/?error=auth_failed`)
}
