import { createClient } from '@supabase/supabase-js';

// Consistent environment check as per spec
const isDevelopment = process.env.NEXT_PUBLIC_APP_MODE === 'development';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetTime: Date;
  tier: string;
  used: number;
}

// Constants for rate limiting
const ANONYMOUS_LIMIT = 3;
const FREE_LIMIT = 5;
const UNLIMITED_LIMIT = 999999;

// Obfuscated cookie name
const COOKIE_NAME = '$dekcuf_teg';

/**
 * Anonymous users (before signup) - Cookie-based rate limiting
 */
export async function checkAnonymousRateLimit(): Promise<RateLimitResult> {
  if (isDevelopment) {
    return {
      allowed: true,
      remaining: UNLIMITED_LIMIT,
      limit: UNLIMITED_LIMIT,
      resetTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
      tier: 'development',
      used: 0
    };
  }

  const today = new Date().toISOString().split('T')[0];
  
  // Decode cookie data
  const decodeCookieData = (encoded: string | null): { count: number; date: string } => {
    if (!encoded) return { count: 0, date: '' };
    try {
      const decoded = atob(encoded);
      const [count, date] = decoded.split('|');
      return { count: parseInt(count) || 0, date: date || '' };
    } catch {
      return { count: 0, date: '' };
    }
  };
  
  const storedData = decodeCookieData(getCookie(COOKIE_NAME));
  
  // Reset if new day
  if (storedData.date !== today) {
    return {
      allowed: true,
      remaining: ANONYMOUS_LIMIT,
      limit: ANONYMOUS_LIMIT,
      resetTime: getNextMidnight(),
      tier: 'anonymous',
      used: 0
    };
  }

  const used = storedData.count;
  const remaining = Math.max(0, ANONYMOUS_LIMIT - used);
  const allowed = used < ANONYMOUS_LIMIT;

  return {
    allowed,
    remaining,
    limit: ANONYMOUS_LIMIT,
    resetTime: getNextMidnight(),
    tier: 'anonymous',
    used
  };
}

/**
 * Authenticated users - Database-based rate limiting
 */
export async function checkUserRateLimit(userId: string): Promise<RateLimitResult> {
  if (isDevelopment) {
    return {
      allowed: true,
      remaining: UNLIMITED_LIMIT,
      limit: UNLIMITED_LIMIT,
      resetTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
      tier: 'development',
      used: 0
    };
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  // Get user subscription info from database
  const { data: user } = await supabase
    .from('users')
    .select('subscription_tier, subscription_status')
    .eq('id', userId)
    .single();

  // Determine tier from database subscription info
  const tier = (user?.subscription_status === 'active' && user?.subscription_tier) 
    ? user.subscription_tier 
    : 'free';
  const today = new Date().toISOString().split('T')[0];
  
  const { data: rateLimitRecord } = await supabase
    .from('user_rate_limits')
    .select('usage_count, reset_date')
    .eq('user_id', userId)
    .single();

  // Calculate used first
  const used = (rateLimitRecord && tier === 'free') ? (rateLimitRecord.reset_date === today ? rateLimitRecord.usage_count || 0 : 0) : rateLimitRecord?.usage_count || 0;
  const limit = tier === 'free' ? FREE_LIMIT : UNLIMITED_LIMIT;
  const remaining = tier === 'free' ? Math.max(0, limit - used) : UNLIMITED_LIMIT;
  const allowed = used < limit;

  return {
    allowed,
    remaining,
    limit,
    resetTime: getNextMidnight(),
    tier,
    used
  };
}

/**
 * Helper functions for cookie management
 */
function getCookie(name: string): string | null {
  if (typeof window === 'undefined') return null;
  
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) {
    return parts.pop()?.split(';').shift() || null;
  }
  return null;
}

function getNextMidnight(): Date {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);
  return tomorrow;
}

/**
 * Rate limit display helper
 */
export function getRateLimitDisplay(rateLimit: RateLimitResult | null): string {
  if (!rateLimit) return 'Loading...';
  
  if (isDevelopment) return 'Dev Mode';
  
  if (rateLimit.tier === 'unlimited' || rateLimit.tier === 'pay_per_use') {
    return `${rateLimit.used}/∞ queries`;
  }
  
  return `${rateLimit.used}/${rateLimit.limit} queries`;
}