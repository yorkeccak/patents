import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const admin = vi.hoisted(() => ({
  listUsers: vi.fn(),
  createUser: vi.fn(),
  updateUserById: vi.fn(),
  generateLink: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { admin } }) }));

const others = Array.from({ length: 1000 }, (_, i) => ({ id: `other-${i}`, email: `user${i}@acme.example` }));
const jo = { id: 'jo', email: 'jo@acme.example' };

let accounts: { id: string; email: string }[];
let userinfo: { email_verified?: unknown };

function tokenFor(clientId: string) {
  return `header.${Buffer.from(JSON.stringify({ client_id: clientId })).toString('base64url')}.signature`;
}

async function signIn(token = tokenFor('this-app')) {
  const { POST } = await import('./route');
  const response = await POST(
    new NextRequest('https://app.example/api/auth/valyu/session', {
      method: 'POST',
      body: JSON.stringify({ valyu_access_token: token }),
    })
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
  vi.stubEnv('NEXT_PUBLIC_VALYU_CLIENT_ID', 'this-app');
  vi.stubGlobal('fetch', async () => Response.json({ sub: 's', email: 'Jo@Acme.example', ...userinfo }));
  accounts = [...others, jo];
  userinfo = { email_verified: true };
  admin.listUsers.mockImplementation(async ({ page = 1, perPage = 50 } = {}) => ({
    data: { users: accounts.slice((page - 1) * perPage, page * perPage) },
    error: null,
  }));
  admin.createUser.mockResolvedValue({
    data: { user: null },
    error: { code: 'email_exists', message: 'exists' },
  });
  admin.generateLink.mockResolvedValue({ data: { properties: { hashed_token: 'hash' } }, error: null });
});

describe('POST /api/auth/valyu/session', () => {
  it('finds an account past the first page, whatever the email case', async () => {
    expect(await signIn()).toMatchObject({ status: 200, body: { user_id: 'jo' } });
    expect(admin.createUser).not.toHaveBeenCalled();
  });

  it('does not create an account when the lookup fails', async () => {
    admin.listUsers.mockResolvedValue({ data: { users: [] }, error: new Error('unavailable') });
    expect((await signIn()).status).toBe(500);
    expect(admin.createUser).not.toHaveBeenCalled();
  });

  it('signs in to an account created during the lookup', async () => {
    accounts = others;
    admin.createUser.mockImplementation(async () => {
      accounts = [...others, jo];
      return { data: { user: null }, error: { code: 'email_exists', message: 'exists' } };
    });
    expect(await signIn()).toMatchObject({ status: 200, body: { user_id: 'jo' } });
  });

  it('accepts only tokens issued to this app', async () => {
    expect((await signIn(tokenFor('another-app'))).status).toBe(401);
    expect((await signIn('token')).status).toBe(401);
    expect(admin.listUsers).not.toHaveBeenCalled();
    expect(admin.generateLink).not.toHaveBeenCalled();
  });

  it('accepts only verified emails', async () => {
    for (const email_verified of [false, undefined, 'true']) {
      userinfo = { email_verified };
      expect((await signIn()).status).toBe(403);
    }
    expect(admin.listUsers).not.toHaveBeenCalled();
  });
});
