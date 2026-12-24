import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getTokenClientId } from '@/lib/valyu-token';

/**
 * Valyu OAuth Session Creation
 *
 * After OAuth token exchange, this endpoint:
 * 1. Fetches user info from Valyu using the access token
 * 2. Creates or finds the user in Patents Supabase
 * 3. Creates a session for that user
 * 4. Returns session tokens that can be used with Supabase client
 */

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const VALYU_CLIENT_ID = process.env.NEXT_PUBLIC_VALYU_CLIENT_ID || '';
// Support both VALYU_APP_URL (server) and NEXT_PUBLIC_VALYU_APP_URL (client)
const VALYU_APP_URL = process.env.VALYU_APP_URL || process.env.NEXT_PUBLIC_VALYU_APP_URL || 'https://platform.valyu.ai';

const USERS_PER_PAGE = 1000;

async function findUserByEmail(supabaseAdmin: SupabaseClient, email: string) {
  const target = email.toLowerCase();
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: USERS_PER_PAGE,
    });
    if (error) throw error;

    const user = data.users.find(u => u.email?.toLowerCase() === target);
    if (user) return user;
    if (data.users.length < USERS_PER_PAGE) return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { valyu_access_token } = body;

    if (typeof valyu_access_token !== 'string' || !valyu_access_token) {
      return NextResponse.json(
        { error: 'missing_token', error_description: 'valyu_access_token is required' },
        { status: 400 }
      );
    }

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error('[Valyu Session] Missing Supabase configuration');
      return NextResponse.json(
        { error: 'server_error', error_description: 'Supabase not configured' },
        { status: 500 }
      );
    }

    // 1. Fetch user info from Valyu
    const userinfoUrl = `${VALYU_APP_URL}/api/oauth/userinfo`;
    console.log('[Valyu Session] Fetching userinfo from:', userinfoUrl);

    const userInfoResponse = await fetch(userinfoUrl, {
      headers: {
        'Authorization': `Bearer ${valyu_access_token}`,
      },
    });

    if (!userInfoResponse.ok) {
      const errorText = await userInfoResponse.text();
      console.error('[Valyu Session] Failed to fetch user info:', userInfoResponse.status, errorText.substring(0, 200));
      return NextResponse.json(
        { error: 'userinfo_failed', error_description: 'Failed to fetch user info from Valyu' },
        { status: 401 }
      );
    }

    // Valyu has accepted the token, so its claims can be read. It must have been
    // issued to this app.
    if (!VALYU_CLIENT_ID || getTokenClientId(valyu_access_token) !== VALYU_CLIENT_ID) {
      console.error('[Valyu Session] Token client does not match this app');
      return NextResponse.json(
        { error: 'invalid_client', error_description: 'Please sign in again' },
        { status: 401 }
      );
    }

    const valyuUser = await userInfoResponse.json();
    console.log('[Valyu Session] Got user info:', {
      sub: valyuUser.sub,
      email: valyuUser.email,
      name: valyuUser.name
    });

    if (!valyuUser.email) {
      return NextResponse.json(
        { error: 'missing_email', error_description: 'Valyu user does not have an email' },
        { status: 400 }
      );
    }

    if (valyuUser.email_verified !== true) {
      return NextResponse.json(
        { error: 'email_not_verified', error_description: 'Please verify your email with Valyu, then sign in again' },
        { status: 403 }
      );
    }

    // 2. Create admin Supabase client
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // 3. Check if user exists
    let userId: string | undefined;
    let existingUser = await findUserByEmail(supabaseAdmin, valyuUser.email);

    if (!existingUser) {
      // Create new user
      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email: valyuUser.email,
        email_confirm: true, // Auto-confirm since Valyu already verified
        user_metadata: {
          valyu_sub: valyuUser.sub,
          full_name: valyuUser.name || valyuUser.given_name,
          avatar_url: valyuUser.picture,
          valyu_user_type: valyuUser.valyu_user_type,
          valyu_organisation_id: valyuUser.valyu_organisation_id,
          valyu_organisation_name: valyuUser.valyu_organisation_name,
        },
      });

      if (createError?.code === 'email_exists') {
        // Another request may have created the account since the first lookup
        existingUser = await findUserByEmail(supabaseAdmin, valyuUser.email);
      }

      if (createError && !existingUser) {
        console.error('[Valyu Session] Failed to create user:', createError);
        return NextResponse.json(
          { error: 'create_user_failed', error_description: createError.message },
          { status: 500 }
        );
      }

      if (newUser.user) {
        userId = newUser.user.id;
        console.log('[Valyu Session] Created new user:', userId);
      }
    }

    if (existingUser) {
      userId = existingUser.id;
      console.log('[Valyu Session] Found existing user:', userId);

      // Update user metadata with latest Valyu info
      await supabaseAdmin.auth.admin.updateUserById(userId, {
        user_metadata: {
          valyu_sub: valyuUser.sub,
          full_name: valyuUser.name || valyuUser.given_name,
          avatar_url: valyuUser.picture,
          valyu_user_type: valyuUser.valyu_user_type,
          valyu_organisation_id: valyuUser.valyu_organisation_id,
          valyu_organisation_name: valyuUser.valyu_organisation_name,
        },
      });
    }

    // 4. Generate a magic link to create a session
    // We use generateLink with type 'magiclink' to get a token we can use
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: valyuUser.email,
    });

    if (linkError) {
      console.error('[Valyu Session] Failed to generate link:', linkError);
      return NextResponse.json(
        { error: 'session_failed', error_description: linkError.message },
        { status: 500 }
      );
    }

    // Extract the token from the link
    // The link format is: {SITE_URL}/auth/confirm?token_hash={TOKEN}&type=magiclink
    const linkUrl = new URL(linkData.properties.hashed_token ?
      `${SUPABASE_URL}/auth/v1/verify?token=${linkData.properties.hashed_token}&type=magiclink` :
      linkData.properties.action_link
    );

    // Return the verification details so client can complete sign-in
    // Note: Only return token_hash, not verification_url (security: minimize exposed data)
    return NextResponse.json({
      user_id: userId,
      email: valyuUser.email,
      token_hash: linkData.properties.hashed_token,
      valyu_user: {
        sub: valyuUser.sub,
        name: valyuUser.name,
        email: valyuUser.email,
        picture: valyuUser.picture,
        valyu_user_type: valyuUser.valyu_user_type,
        valyu_organisation_id: valyuUser.valyu_organisation_id,
      },
    });
  } catch (error) {
    console.error('[Valyu Session] Unexpected error:', error);
    return NextResponse.json(
      { error: 'server_error', error_description: 'An unexpected error occurred' },
      { status: 500 }
    );
  }
}
