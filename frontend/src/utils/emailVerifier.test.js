import { describe, expect, it } from 'vitest';
import { inspectGmailLocally } from './emailVerifier';

describe('inspectGmailLocally', () => {
  it('blocks disposable and temporary email domains', () => {
    const res1 = inspectGmailLocally('user123@tempmail.com');
    expect(res1.is_valid).toBe(false);
    expect(res1.is_temporary).toBe(true);

    const res2 = inspectGmailLocally('someone@yopmail.com');
    expect(res2.is_valid).toBe(false);
    expect(res2.is_temporary).toBe(true);
  });

  it('rejects non-Gmail domains and invalid short Gmail usernames', () => {
    const yahoo = inspectGmailLocally('landowner@yahoo.com');
    expect(yahoo.is_valid).toBe(false);
    expect(yahoo.is_gmail).toBe(false);

    const shortUser = inspectGmailLocally('abc@gmail.com');
    expect(shortUser.is_valid).toBe(false);
  });

  it('accepts valid real Gmail addresses', () => {
    const ok = inspectGmailLocally('  Thomas.Mathew99@gmail.com  ');
    expect(ok.is_valid).toBe(true);
    expect(ok.is_gmail).toBe(true);
    expect(ok.is_temporary).toBe(false);
    expect(ok.normalized_email).toBe('thomas.mathew99@gmail.com');
  });
});
