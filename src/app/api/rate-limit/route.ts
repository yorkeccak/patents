import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { checkAnonymousRateLimit, checkUserRateLimit } from '@/lib/rate-limit';

/**
 * GET /api/rate-limit - Fetch current rate limit status
 */
export async function GET(request: NextRequest) {
  try {
    // Check if development mode (consistent with spec)
    const isDevelopment = process.env.NEXT_PUBLIC_APP_MODE === 'development';
    
    if (isDevelopment) {
      return NextResponse.json({
        allowed: true,
        remaining: 999999,
        limit: 999999,
        resetTime: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        tier: 'development',
        used: 0,
        isAuthenticated: false,
      });
    }

    // Get authenticated user
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    let rateLimitResult;

    if (user) {
      // Authenticated user - use database-based rate limiting
      rateLimitResult = await checkUserRateLimit(user.id);
      console.log('[Rate Limit API] Authenticated user rate limit result:', rateLimitResult);
      
      return NextResponse.json({
        ...rateLimitResult,
        resetTime: rateLimitResult.resetTime.toISOString(),
        isAuthenticated: true,
        userId: user.id,
      });
    } else {
      // Anonymous user - use cookie-based rate limiting
      rateLimitResult = await checkAnonymousRateLimit();
      
      return NextResponse.json({
        ...rateLimitResult,
        resetTime: rateLimitResult.resetTime.toISOString(),
        isAuthenticated: false,
      });
    }
  } catch (error) {
    console.error('[Rate Limit API] GET error:', error);
    
    // Fallback to safe defaults
    return NextResponse.json({
      allowed: true,
      remaining: 5,
      limit: 5,
      resetTime: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      tier: 'anonymous',
      used: 0,
      isAuthenticated: false,
    }, { status: 500 });
  }
}
