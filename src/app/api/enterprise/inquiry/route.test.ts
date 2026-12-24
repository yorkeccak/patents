import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const send = vi.hoisted(() => vi.fn());
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

const inquiry = {
  companyName: 'Acme Corp',
  companySize: '',
  industry: '',
  contactName: 'Jo Doe',
  contactEmail: 'jo@acme.example',
  jobTitle: 'VP of Research',
  useCase: 'First line\nSecond line',
  bookedCall: true,
};

let POST: typeof import('./route').POST;

function submit(body: unknown, address = '192.0.2.1') {
  return POST(
    new NextRequest('https://app.example/api/enterprise/inquiry', {
      method: 'POST',
      headers: { 'x-real-ip': address },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(async () => {
  send.mockReset().mockResolvedValue({ data: { id: '1' }, error: null });
  vi.resetModules();
  ({ POST } = await import('./route'));
});

describe('POST /api/enterprise/inquiry', () => {
  it('accepts the form as submitted with its optional fields left empty', async () => {
    expect((await submit(inquiry)).status).toBe(200);
    const email = send.mock.calls[0][0];
    expect(email.replyTo).toBe('jo@acme.example');
    expect(email.html).toContain('First line\nSecond line');
  });

  it('shows submitted markup as text in every field', async () => {
    const markup = '<img src="x">\'&';
    const response = await submit({
      ...inquiry,
      companyName: markup,
      companySize: markup,
      industry: markup,
      contactName: markup,
      jobTitle: markup,
      useCase: markup,
    });
    expect(response.status).toBe(200);
    const { html } = send.mock.calls[0][0];
    expect(html).not.toContain('<img');
    expect(html.split('&lt;img src=&quot;x&quot;&gt;&#39;&amp;')).toHaveLength(8);
  });

  it('keeps the subject on one line', async () => {
    await submit({ ...inquiry, companyName: 'Acme\r\nBcc: a@b.example\u2028x' });
    expect(send.mock.calls[0][0].subject).toMatch(/Acme Bcc: a@b\.example x$/);
  });

  it('keeps extra mailto parameters out of the reply link', async () => {
    await submit({ ...inquiry, contactEmail: 'jo?cc=x&body=y@acme.example' });
    expect(send.mock.calls[0][0].html).toContain('href="mailto:jo%3Fcc%3Dx%26body%3Dy@acme.example"');
  });

  it.each([
    ['a missing field', { companyName: undefined }],
    ['a blank field', { contactName: '  ' }],
    ['a non-text field', { useCase: { a: 1 } }],
    ['an overlong field', { useCase: 'a'.repeat(10_001) }],
    ['a malformed email', { contactEmail: 'jo@acme' }],
    ['two email addresses', { contactEmail: 'a@b.example,c@d.example' }],
    ['a line break inside the email', { contactEmail: 'jo@acme.example\r\nBcc: a@b.example' }],
  ])('rejects %s without sending', async (_name, change) => {
    expect((await submit({ ...inquiry, ...change })).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('reports a failure when the email service refuses the message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    send.mockResolvedValue({ data: null, error: { name: 'application_error', message: 'unavailable' } });
    expect((await submit(inquiry)).status).toBe(500);
  });

  it('limits repeat enquiries from one address but not from others', async () => {
    for (let i = 0; i < 5; i++) expect((await submit(inquiry)).status).toBe(200);
    expect((await submit(inquiry)).status).toBe(429);
    expect((await submit(inquiry, '192.0.2.2')).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(6);
  });
});
